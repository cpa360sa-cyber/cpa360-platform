/* CPA360 — public permit application page (apply.html#o=<org id>[&t=<permit type id>]). Plain script, no login.
   Apply: choose the permit type, fill in who / where / what / how much / when, attach an ID copy or site map (photos
   are shrunk on the phone first), tick the declaration → the permit-apply Edge Function saves it in Land & Assets →
   Permits as a new application and returns a reference (APP-2026-0001).
   Track: reference + the phone number used on the form → the application's progress, fee due, and the reason if
   more information is needed or it was not approved. */
(function () {
  "use strict";
  var env = window.__CPA360_ENV || {};
  var FN = (env.FUNCTIONS_URL || (env.SUPABASE_URL || "").replace(/\/+$/, "") + "/functions/v1") + "/permit-apply";
  var root = document.getElementById("root");
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); };
  var hp = function (k) { var m = new RegExp("[#&]" + k + "=([^&]+)").exec(location.hash); return m ? decodeURIComponent(m[1]) : ""; };
  var org = hp("o"), preType = hp("t");
  var info = null, mode = "apply", files = [];
  var MAX_FILES = 4, MAX_BYTES = 10 * 1024 * 1024;
  var shareUrl = location.href.replace(/#.*$/, "") + "#o=" + org;

  function post(body) {
    var isForm = typeof body !== "string";
    return fetch(FN, { method: "POST", body: body, headers: isForm ? undefined : { "Content-Type": "application/json" } })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); });
  }
  function note(title, text) { root.innerHTML = "<h1>" + esc(title) + '</h1><p class="muted">' + esc(text) + "</p>"; }
  var fmt = function (iso) { return iso ? new Date(String(iso).slice(0, 10) + "T12:00:00").toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }) : ""; };
  var rands = function (n) { return "R " + Math.round(+n || 0).toLocaleString("en-ZA"); };
  var feeText = function (t) {
    if (+t.fee_per_unit > 0) return "Fee " + (+t.fee > 0 ? rands(t.fee) + " + " : "") + rands(t.fee_per_unit) + " per " + (t.unit_name || "unit") + " if approved";
    return +t.fee > 0 ? "Fee " + rands(t.fee) + " if approved" : "No fee";
  };

  if (!/^[0-9a-f-]{36}$/i.test(org)) { note("This link isn't complete", "Please open the full link you were sent, or ask the CPA office for it."); return; }
  if (!env.SUPABASE_URL && !env.FUNCTIONS_URL) { note("Not available", "This page isn't set up correctly. Please contact the CPA office."); return; }
  if (/[#&]track\b/.test(location.hash)) mode = "track";

  post(JSON.stringify({ action: "info", org: org })).then(function (res) {
    if (!res.ok) { note("This link isn't valid", (res.j && res.j.error) || "Please ask the CPA office for the right link."); return; }
    info = res.j; paint();
  }).catch(function () { note("No connection", "Please check your internet connection and open the link again."); });

  function paint() {
    root.innerHTML = '<div class="tabs" role="group" aria-label="Apply or track"><button type="button" id="m-apply">Apply</button><button type="button" id="m-track">Track my application</button></div><div id="body"></div>';
    document.getElementById("m-apply").setAttribute("aria-pressed", String(mode === "apply"));
    document.getElementById("m-track").setAttribute("aria-pressed", String(mode === "track"));
    document.getElementById("m-apply").onclick = function () { mode = "apply"; paint(); };
    document.getElementById("m-track").onclick = function () { mode = "track"; paint(); };
    (mode === "apply" ? applyForm : trackForm)(document.getElementById("body"));
  }

  /* ------------------------------------------------------------------ apply --- */
  function applyForm(host) {
    var types = info.types || [];
    if (!types.length) { host.innerHTML = "<h1>Applications are closed</h1><p class='muted'>" + esc(info.cpa_name) + " is not taking permit applications online right now. Please contact the CPA office.</p>"; return; }
    var only = types.filter(function (t) { return t.id === preType; });
    var list = only.length ? only : types;
    host.innerHTML =
      "<h1>Apply for a permit</h1>" +
      '<p class="muted">' + esc(info.cpa_name) + " — you need a permit before you harvest, collect, graze, remove or build anything on CPA land. Applying is free" + (types.some(function (t) { return +t.fee > 0 || +t.fee_per_unit > 0; }) ? "; a permit fee is only payable once your application is approved" : "") + ".</p>" +
      "<h2>1. What do you need a permit for?</h2>" +
      '<div class="types" role="radiogroup" aria-label="Permit type">' + list.map(function (t, i) {
        return '<label class="type"><input type="radio" name="type" value="' + esc(t.id) + '"' + (list.length === 1 ? " checked" : "") + "><span><b>" + esc(t.name) + "</b>" +
          (t.description ? "<small>" + esc(t.description) + "</small>" : "") +
          "<small>" + feeText(t) + " · valid up to " + t.validity_days + " days" + (t.requires_inspection ? " · site inspection first" : "") + "</small></span></label>";
      }).join("") + "</div>" +
      "<h2>2. About you</h2>" +
      '<label for="name">Full name</label><input id="name" type="text" autocomplete="name">' +
      '<div class="two"><div><label for="phone">Cell number</label><input id="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="082 123 4567"></div>' +
      '<div><label for="idn">ID number <span class="opt">(optional)</span></label><input id="idn" type="tel" inputmode="numeric" maxlength="16" autocomplete="off"></div></div>' +
      '<label for="email">E-mail <span class="opt">(optional — to receive your permit)</span></label><input id="email" type="email" autocomplete="email">' +
      '<label for="atype">You are</label><select id="atype"><option>CPA member</option><option>Non-member</option><option>Contractor / company</option></select>' +
      '<div id="co" hidden><label for="company">Company / contractor name</label><input id="company" type="text" autocomplete="organization"></div>' +
      '<div id="mem"><label for="mref">CPA member number <span class="opt">(if you know it, e.g. MCPA-024-D1-1)</span></label><input id="mref" type="text" autocapitalize="characters"></div>' +
      "<h2>3. Where, what and how much</h2>" +
      '<label for="site">Site, portion or village</label><input id="site" type="text">' +
      '<label for="loc">GPS or directions <span class="opt">(optional)</span></label><input id="loc" type="text" placeholder="e.g. -25.123, 30.456 or ‘behind the school’">' +
      '<label for="item" id="item-l">What</label><input id="item" type="text">' +
      '<label for="qty" id="qty-l">How much</label><input id="qty" type="text">' +
      '<label for="purpose">Purpose</label><select id="purpose"><option value="">Choose…</option><option>Commercial sale</option><option>Own use</option><option>Land clearing</option><option>Community project</option><option>Other</option></select>' +
      '<div class="two"><div><label for="from">From <span class="opt">(date)</span></label><input id="from" type="date"></div><div><label for="to">Until <span class="opt">(date)</span></label><input id="to" type="date"></div></div>' +
      '<label for="method">How will you do it? <span class="opt">(method, equipment, who will work)</span></label><textarea id="method"></textarea>' +
      '<label for="transport">Transport <span class="opt">(vehicle type / registration, if any)</span></label><input id="transport" type="text">' +
      '<label for="buyer">Buyer <span class="opt">(if you will sell it)</span></label><input id="buyer" type="text">' +
      "<h2>4. Attach documents <span class='opt' style='font-weight:400;color:var(--muted)'>(optional)</span></h2>" +
      '<p class="muted">A photo of your ID, a site map, or any government licence you already have. Up to ' + MAX_FILES + " photos or PDFs.</p>" +
      '<input id="files" type="file" accept="image/*,application/pdf" multiple><div class="files" id="flist"></div>' +
      '<label for="note">Anything else? <span class="opt">(optional)</span></label><textarea id="note"></textarea>' +
      '<div class="hp" aria-hidden="true"><label for="website">Website</label><input id="website" type="text" tabindex="-1" autocomplete="off"></div>' +
      '<label class="consent"><input type="checkbox" id="ok"><span>I declare that these details are true. I understand that I may not start before the permit is issued, that I must keep to its conditions, and that a CPA permit does not replace any government licence the law requires.</span></label>' +
      '<div class="row"><button type="button" class="primary" id="send">Send my application</button></div>' +
      '<div class="msg" id="msg" role="status"></div>';
    var $ = function (id) { return document.getElementById(id); };
    function labels() {
      var sel = host.querySelector("input[name=type]:checked"), t = sel && types.filter(function (x) { return x.id === sel.value; })[0];
      $("item-l").textContent = t ? t.item_label : "What";
      $("qty-l").textContent = t ? t.qty_label : "How much";
    }
    host.querySelectorAll("input[name=type]").forEach(function (r) { r.onchange = labels; });
    labels();
    $("atype").onchange = function () { $("co").hidden = $("atype").value !== "Contractor / company"; $("mem").hidden = $("atype").value !== "CPA member"; };
    $("files").onchange = function () {
      var picked = [].slice.call($("files").files || []);
      $("flist").textContent = "";
      if (picked.length > MAX_FILES) { $("flist").textContent = "Please choose at most " + MAX_FILES + " files."; files = []; return; }
      Promise.all(picked.map(shrink)).then(function (out) {
        files = out;
        var big = out.filter(function (f) { return f.size > MAX_BYTES; });
        $("flist").textContent = big.length ? "“" + big[0].name + "” is too big (10 MB per file)." : out.map(function (f) { return f.name + " (" + Math.max(1, Math.round(f.size / 1024)) + " KB)"; }).join(" · ");
        if (big.length) files = [];
      });
    };
    $("send").onclick = function () {
      var msg = $("msg"); msg.className = "msg"; msg.textContent = "";
      var err = function (t, focus) { msg.className = "msg err"; msg.textContent = t; if (focus && $(focus)) $(focus).focus(); };
      var sel = host.querySelector("input[name=type]:checked");
      if (!sel) return err("Please choose what you need a permit for.");
      if ($("name").value.trim().length < 3) return err("Please type your full name.", "name");
      if ($("phone").value.replace(/\D/g, "").length < 9) return err("Please type your cell number.", "phone");
      var idn = $("idn").value.replace(/\D/g, "");
      if (idn && idn.length !== 13) return err("An ID number has 13 digits — please check it, or leave it empty.", "idn");
      if (!$("site").value.trim()) return err("Please say where (site, portion or village).", "site");
      if (!$("item").value.trim()) return err("Please fill in “" + $("item-l").textContent + "”.", "item");
      if (!$("qty").value.trim()) return err("Please fill in “" + $("qty-l").textContent + "”.", "qty");
      if ($("from").value && $("to").value && $("to").value < $("from").value) return err("The ‘until’ date is before the ‘from’ date.", "to");
      if (!$("ok").checked) return err("Please tick the declaration.");
      var fd = new FormData();
      var put = function (k, v) { fd.append(k, v == null ? "" : v); };
      put("org", org); put("type_id", sel.value); put("name", $("name").value.trim()); put("phone", $("phone").value.trim()); put("email", $("email").value.trim());
      put("id_number", idn); put("applicant_type", $("atype").value); put("company", $("company").value.trim()); put("member_ref", $("mref").value.trim());
      put("site", $("site").value.trim()); put("location", $("loc").value.trim()); put("item", $("item").value.trim()); put("quantity", $("qty").value.trim());
      put("purpose", $("purpose").value); put("date_from", $("from").value); put("date_to", $("to").value); put("method", $("method").value.trim());
      put("transport", $("transport").value.trim()); put("buyer", $("buyer").value.trim()); put("note", $("note").value.trim());
      put("consent", "1"); put("website", $("website").value);
      files.forEach(function (f) { fd.append("files", f, f.name); });
      var b = $("send"); b.disabled = true; msg.textContent = "Sending…";
      post(fd).then(function (res) {
        if (res.ok) { done(res.j, $("phone").value.trim()); return; }
        b.disabled = false; err((res.j && res.j.error) || "Couldn't send — please try again.");
      }).catch(function () { b.disabled = false; err("No connection — please try again."); });
    };
  }
  /* big phone photos → ≤1800px JPEG (saves data); PDFs and small images go as they are */
  function shrink(f) {
    if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 900 * 1024 || !window.createImageBitmap) return Promise.resolve(f);
    return createImageBitmap(f).then(function (bmp) {
      var k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height)), cv = document.createElement("canvas");
      cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
      cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
      return new Promise(function (res) { cv.toBlob(function (bl) { res(bl ? new File([bl], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f); }, "image/jpeg", 0.82); });
    }).catch(function () { return f; });
  }
  function done(j, phone) {
    root.innerHTML = '<div class="done"><div class="tick" aria-hidden="true">&#10003;</div><h1>Application sent</h1>' +
      '<p class="muted">' + esc(j.cpa_name || info.cpa_name) + " has received your application. Your reference number is:</p>" +
      '<div class="ref">' + esc(j.reference) + "</div>" +
      '<p class="muted">Please <b>keep this number</b> (take a screenshot). Use it with your cell number to track your application.' + (+j.fee > 0 ? " If it is approved, the permit fee will be about " + esc(rands(j.fee)) + "." : "") + " Do not start until your permit is issued.</p>" +
      '<div class="row"><button type="button" id="tr">Track my application</button><a class="btn wa" id="wa" target="_blank" rel="noopener">Save to my WhatsApp</a></div></div>';
    document.getElementById("tr").onclick = function () { mode = "track"; paint(); document.getElementById("ref").value = j.reference; document.getElementById("tph").value = phone; };
    document.getElementById("wa").href = "https://wa.me/?text=" + encodeURIComponent("My permit application to " + (j.cpa_name || info.cpa_name) + ": reference " + j.reference + ". Track it here: " + shareUrl + "&track");
  }

  /* ------------------------------------------------------------------ track --- */
  function trackForm(host) {
    host.innerHTML = "<h1>Track my application</h1>" +
      '<p class="muted">Type the reference number you received (e.g. APP-' + new Date().getFullYear() + "-0012) or your permit number, and the cell number you used on the form.</p>" +
      '<label for="ref">Reference or permit number</label><input id="ref" type="text" autocapitalize="characters" autocomplete="off">' +
      '<label for="tph">Cell number</label><input id="tph" type="tel" inputmode="tel" autocomplete="tel">' +
      '<div class="row"><button type="button" class="primary" id="go">Check</button></div><div class="msg" id="msg" role="status"></div><div id="res"></div>';
    var $ = function (id) { return document.getElementById(id); };
    $("go").onclick = function () {
      var msg = $("msg"); msg.className = "msg"; msg.textContent = "Checking…"; $("res").innerHTML = "";
      post(JSON.stringify({ action: "track", org: org, ref: $("ref").value, phone: $("tph").value })).then(function (res) {
        if (!res.ok) { msg.className = "msg err"; msg.textContent = (res.j && res.j.error) || "Something went wrong — please try again."; return; }
        msg.textContent = "";
        var d = res.j;
        $("res").innerHTML = '<div class="badge"><span class="muted">' + esc(d.type) + "</span><b>" + esc(d.stage) + '</b><span class="muted">' + esc(d.explain) + "</span></div>" +
          (d.reason ? '<div class="note"><b>Message from the CPA:</b> ' + esc(d.reason) + "</div>" : "") +
          (d.fee_due ? '<div class="note"><b>Fee due: ' + esc(rands(d.fee_due)) + "</b> — pay at the CPA office or as they direct, quoting " + esc(d.reference) + ".</div>" : "") +
          "<dl><dt>Reference</dt><dd>" + esc(d.reference) + "</dd>" + (d.permit_number ? "<dt>Permit number</dt><dd>" + esc(d.permit_number) + "</dd>" : "") +
          "<dt>Applicant</dt><dd>" + esc(d.applicant) + "</dd><dt>Applied</dt><dd>" + esc(fmt(d.submitted_at)) + "</dd>" +
          (d.valid_from || d.valid_to ? "<dt>" + (d.permit_number ? "Valid" : "Requested") + "</dt><dd>" + esc(fmt(d.valid_from) || "…") + " – " + esc(fmt(d.valid_to) || "…") + "</dd>" : "") + "</dl>";
      }).catch(function () { msg.className = "msg err"; msg.textContent = "No connection — please try again."; });
    };
    $("ref").addEventListener("keydown", function (e) { if (e.key === "Enter") $("go").onclick(); });
    $("tph").addEventListener("keydown", function (e) { if (e.key === "Enter") $("go").onclick(); });
  }
})();
