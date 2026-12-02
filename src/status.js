/* CPA360 — beneficiary self-service status check (status.html#o=<org id>[&r=<member no>]).
   Plain script, no login, no libraries. A beneficiary types their SA ID number (or member number +
   surname) and sees whether they are Verified on the register, their household's progress and whether
   their card signature is on file. The member-status Edge Function does the matching; the ID number is
   only sent to it, never stored. The link is shared on WhatsApp (group message, QR poster, or a personal
   message with the member number pre-filled). */
(function () {
  "use strict";
  var env = window.__CPA360_ENV || {};
  var FN = (env.FUNCTIONS_URL || (env.SUPABASE_URL || "").replace(/\/+$/, "") + "/functions/v1") + "/member-status";
  var root = document.getElementById("root");
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); };
  var hp = function (k) { var m = new RegExp("[#&]" + k + "=([^&]+)").exec(location.hash); return m ? decodeURIComponent(m[1]) : ""; };
  var org = hp("o"), refPre = hp("r").toUpperCase();
  var cpa = "your CPA";
  var shareUrl = location.href.replace(/#.*$/, "") + "#o=" + org;   // the general link — never carries a member number

  function call(body) {
    body.org = org;
    return fetch(FN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); });
  }
  function note(title, text) { root.innerHTML = "<h1>" + esc(title) + '</h1><p class="muted">' + esc(text) + "</p>"; }

  if (!/^[0-9a-f-]{36}$/i.test(org)) { note("This link isn't complete", "Please open the full link you were sent, or ask the CPA office for it."); return; }
  if (!env.SUPABASE_URL && !env.FUNCTIONS_URL) { note("Not available", "This page isn't set up correctly. Please contact the CPA office."); return; }

  call({ action: "info" }).then(function (res) {
    if (!res.ok) { note("This link isn't valid", (res.j && res.j.error) || "Please ask the CPA office for the right link."); return; }
    cpa = res.j.cpa_name || cpa; form();
  }).catch(function () { note("No connection", "Please check your internet connection and open the link again."); });

  function form() {
    var useRef = !!refPre;
    root.innerHTML =
      "<h1>Check your verification status</h1>" +
      '<p class="muted">' + esc(cpa) + " beneficiary register. Find out if you are verified — you can also check for a parent or grandparent.</p>" +
      '<div class="tabs" role="group" aria-label="How to find your record"><button type="button" id="t-id">ID number</button><button type="button" id="t-ref">Member number</button></div>' +
      '<div id="f-id"><label for="idn">ID number (13 digits)</label><input id="idn" type="tel" inputmode="numeric" maxlength="16" autocomplete="off" placeholder="e.g. 8001015009087"></div>' +
      '<div id="f-ref"><label for="ref">Member number</label><input id="ref" type="text" autocapitalize="characters" autocomplete="off" placeholder="e.g. MCPA-024-D1-1" value="' + esc(refPre) + '"></div>' +
      '<label for="sur">Surname</label><input id="sur" type="text" autocomplete="family-name" placeholder="As on the register">' +
      '<div class="row"><button type="button" class="primary" id="go">Check my status</button></div>' +
      '<div class="msg" id="msg" role="status"></div>';
    var $ = function (id) { return document.getElementById(id); };
    function mode(r) {
      useRef = r;
      $("t-id").setAttribute("aria-pressed", String(!r)); $("t-ref").setAttribute("aria-pressed", String(r));
      $("f-id").hidden = r; $("f-ref").hidden = !r; $("msg").textContent = "";
    }
    $("t-id").onclick = function () { mode(false); $("idn").focus(); };
    $("t-ref").onclick = function () { mode(true); $("ref").focus(); };
    mode(useRef);
    var submit = function () {
      var msg = $("msg"); msg.className = "msg"; msg.textContent = "";
      var sur = $("sur").value.trim(), body = { action: "check", surname: sur };
      if (useRef) {
        body.ref = $("ref").value.trim();
        if (!body.ref) return err("Please type your member number.");
        if (sur.length < 2) return err("Please type your surname.");
      } else {
        body.id_number = $("idn").value.replace(/\D/g, "");
        if (body.id_number.length !== 13) return err("An ID number has 13 digits — please check it.");
      }
      var b = $("go"); b.disabled = true; msg.textContent = "Checking…";
      call(body).then(function (res) {
        b.disabled = false;
        if (res.ok) { result(res.j); return; }
        err((res.j && res.j.error) || "Something went wrong — please try again.");
      }).catch(function () { b.disabled = false; err("No connection — please try again."); });
      function err(t) { msg.className = "msg err"; msg.textContent = t; }
    };
    function err(t) { var m = $("msg"); m.className = "msg err"; m.textContent = t; }
    $("go").onclick = submit;
    ["idn", "ref", "sur"].forEach(function (id) { $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); }); });
  }

  var LOOK = {
    Verified: ["s-good", "&#10003;", "Verified", "You are verified on the beneficiary register."],
    Pending: ["s-wait", "&#8987;", "Not yet verified", "You are on the register, but your details have not been verified yet."],
    Disputed: ["s-bad", "!", "Under review (disputed)", "There is a question about your record that the committee needs to resolve."],
    Rejected: ["s-bad", "&#10005;", "Not accepted", "Your record was not accepted onto the register."],
  };
  function result(d) {
    var dead = d.status === "Deceased";
    var L = dead ? ["s-grey", "&#10013;", "Recorded as deceased", "The register shows this person as deceased."] : (LOOK[d.verification] || LOOK.Pending);
    var when = d.verified_on && d.verification === "Verified" ? new Date(d.verified_on + "T12:00:00").toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }) : "";
    var hh = d.household, pct = hh && hh.total ? Math.round(hh.verified / hh.total * 100) : 0;
    var steps = [];
    if (dead) steps.push("If this is wrong, please contact the " + esc(d.cpa_name || cpa) + " office straight away.");
    else if (d.verification === "Verified") {
      steps.push("Nothing more is needed for verification.");
      if (!d.signature_on_file) steps.push("Your membership card still needs your signature — ask the office to send you a signing link on WhatsApp.");
    } else if (d.verification === "Disputed" || d.verification === "Rejected") {
      steps.push("Please contact the " + esc(d.cpa_name || cpa) + " office or your family representative to discuss your record.");
      steps.push("Bring your ID and any documents that show your family link (birth or death certificates, affidavits).");
    } else {
      steps.push("Bring your <b>ID document</b> (or birth certificate for children) to the next verification day, or give a copy to your family representative.");
      if (!d.id_on_file) steps.push("We don't have your ID number on file yet — please bring it so your record can be completed.");
      steps.push("Your status updates here as soon as the office verifies you.");
    }
    root.innerHTML =
      "<h1>" + esc(d.name) + "</h1>" +
      '<p class="muted">' + esc(d.cpa_name || cpa) + "</p>" +
      '<div class="badge ' + L[0] + '"><div class="ico" aria-hidden="true">' + L[1] + "</div><div><b>" + L[2] + '</b><span class="muted">' + L[3] + (when ? " Verified on " + esc(when) + "." : "") + "</span></div></div>" +
      "<dl>" + (d.ref ? "<dt>Member number</dt><dd>" + esc(d.ref) + "</dd>" : "") +
      (d.household_ref ? "<dt>Family (ODI)</dt><dd>" + esc(d.household_ref) + "</dd>" : "") +
      (!dead ? "<dt>Card signature</dt><dd>" + (d.signature_on_file ? "On file" : "Not yet") + "</dd>" : "") + "</dl>" +
      (hh && hh.total > 1 ? '<p class="muted" style="margin-top:14px;">Your family: <b>' + hh.verified + " of " + hh.total + "</b> members verified</p>" +
        '<div class="bar" role="img" aria-label="' + pct + '% of family verified"><i style="width:' + pct + '%"></i></div>' : "") +
      '<div class="next"><h2>What to do next</h2><ul><li>' + steps.join("</li><li>") + "</li></ul></div>" +
      '<div class="row"><button type="button" id="again">Check someone else</button>' +
      '<a class="btn wa" id="share" target="_blank" rel="noopener">Share on WhatsApp</a></div>' +
      '<p class="muted" style="font-size:12.5px;">Keep your member number for next time: <b style="white-space:nowrap;">' + esc(d.ref || "—") + "</b></p>";
    document.getElementById("again").onclick = function () { refPre = ""; form(); };
    document.getElementById("share").href = "https://wa.me/?text=" + encodeURIComponent("Check if you are verified on the " + (d.cpa_name || cpa) + " beneficiary register — you only need your ID number: " + shareUrl);
  }
})();
