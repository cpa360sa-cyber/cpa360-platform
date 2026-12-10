/* CPA360 — a digital permit (permit.html#v=<code>). Plain script, no login. The holder gets this link when the
   permit is issued and can show it on their phone; the QR code on the printed certificate opens the same page,
   so a ranger, committee member or police officer can check on the spot that the permit is genuine and valid
   TODAY (it is read live from the CPA's register — a suspended or revoked permit shows as such at once). */
(function () {
  "use strict";
  var env = window.__CPA360_ENV || {};
  var FN = (env.FUNCTIONS_URL || (env.SUPABASE_URL || "").replace(/\/+$/, "") + "/functions/v1") + "/permit-view";
  var root = document.getElementById("root");
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]; }); };
  var v = ((/[#&]v=([0-9a-fA-F]+)/.exec(location.hash) || [])[1] || "").toLowerCase();
  var fmt = function (iso) { if (!iso) return ""; try { return new Date(String(iso).slice(0, 10) + "T12:00:00").toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }); } catch (e) { return iso; } };
  function note(t, m) { root.innerHTML = "<h1>" + esc(t) + '</h1><p class="muted">' + esc(m) + "</p>"; }
  if (!/^[0-9a-f]{24}$/.test(v)) { note("This permit link isn't complete", "Open the full link from the permit holder's message, or scan the QR code on the certificate."); return; }
  if (!env.SUPABASE_URL && !env.FUNCTIONS_URL) { note("Not available", "This page isn't set up correctly."); return; }
  var LOOK = {
    "Valid": ["s-ok", "&#10003;", "VALID", "This permit is genuine and valid today."],
    "Expired": ["s-bad", "&#10005;", "EXPIRED", "This permit is no longer valid."],
    "Suspended": ["s-bad", "!", "SUSPENDED", "Work under this permit must stop."],
    "Revoked": ["s-bad", "&#10005;", "REVOKED", "This permit has been cancelled."],
    "Not yet valid": ["s-wait", "&#8987;", "NOT YET VALID", "This permit only starts on the date below."],
  };
  fetch(FN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v: v }) })
    .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
    .then(function (res) {
      if (!res.ok) { note("Permit not found", (res.j && res.j.error) || "Please check the link."); return; }
      var p = res.j.permit, L = LOOK[res.j.status] || LOOK.Valid;
      var checked = new Date(res.j.checked_at || Date.now()).toLocaleString("en-ZA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
      var row = function (k, val) { return val ? "<dt>" + esc(k) + "</dt><dd>" + esc(val) + "</dd>" : ""; };
      document.title = p.kind + " " + p.number + " — " + p.cpa_name;
      root.innerHTML =
        '<div class="state ' + L[0] + '" role="status"><div class="ico" aria-hidden="true">' + L[1] + "</div><div><b>" + L[2] + "</b><span>" + L[3] + " Checked " + esc(checked) + ".</span></div></div>" +
        "<h1>" + esc(p.type) + " " + esc(p.kind.toLowerCase()) + '</h1><div class="no">' + esc(p.kind) + " No. " + esc(p.number) + "</div>" +
        '<p class="muted">Issued by <b>' + esc(p.cpa_name) + "</b>" + (p.issued_on ? " on " + esc(fmt(p.issued_on)) : "") + "</p>" +
        (p.note ? '<p style="color:var(--bad);font-weight:600;">' + esc(p.note) + "</p>" : "") +
        "<dl>" + row("Holder", p.holder) + row("ID / member no.", [p.id_masked, p.member_ref].filter(Boolean).join(" · ")) +
        row("Valid", (p.valid_from ? fmt(p.valid_from) : "…") + " – " + (p.valid_to ? fmt(p.valid_to) : "…")) +
        row("Site", p.site) + row(p.item_label, p.item) + row(p.qty_label, p.quantity) + row("Purpose", p.purpose) +
        row("Approved by", p.approved_by) + (p.fee ? row("Fee", "R " + Math.round(p.fee).toLocaleString("en-ZA") + (p.fee_status ? " — " + p.fee_status : "") + (p.receipt ? " (receipt " + p.receipt + ")" : "")) : "") +
        row("Application", p.reference) + "</dl>" +
        (p.conditions.length ? "<h2>Conditions</h2><ol><li>" + p.conditions.map(esc).join("</li><li>") + "</li></ol>" : "") +
        '<p class="muted" style="font-size:12.5px;margin-top:14px;">This permit is personal and may not be transferred. It does not replace any licence the law requires (e.g. forestry, water or mining).</p>' +
        '<div class="row"><button type="button" id="pr">Save / print</button><a class="btn wa" id="sh" target="_blank" rel="noopener">Share</a></div>';
      document.getElementById("pr").onclick = function () { window.print(); };
      document.getElementById("sh").href = "https://wa.me/?text=" + encodeURIComponent(p.kind + " " + p.number + " (" + p.cpa_name + "): " + location.href.replace(/[?#].*$/, "") + "#v=" + v);
    })
    .catch(function () { note("No connection", "Please check your internet connection and open the link again."); });
})();
