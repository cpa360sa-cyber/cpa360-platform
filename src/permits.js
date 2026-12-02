/* CPA360 — Land & Assets → Permits & Licences.
   Two registers in one tab:
     · Permits we issue — anyone who wants to harvest timber, collect firewood, graze, extract sand, cut thatch,
       hunt, trade, build or hold an event on CPA land applies for a permit. Applications come in online
       (apply.html → permit-apply Edge Function) or are captured at the office, and each one has a case file:
         Application Received → Under Review → (Site Inspection) → Approved → (Awaiting Payment) → Issued
       with More Info Needed / Rejected / Withdrawn on the way, and Suspended / Revoked / Expired / Renewed after.
       Approval sets the validity, the authorised quantity, the conditions and the fee; payment is receipted (and
       can go straight into Finance → Transactions); issuing assigns the permit number (e.g. TMB-2026-004) and
       produces the certificate. Harvest returns, inspections, violations and notes build the case history
       (permit_events).
     · Licences we hold — the CPA's own water use licence, mining right, environmental authorisations … with
       expiry warnings.
   Permit types (fee, validity, numbering prefix, standard conditions, inspection required, offered online) are
   set per CPA under "Permit types & fees" (table permit_types; ten common types are seeded).
   Everything the dashboard owns (DATA, commit, modals, the register table, documents …) comes in through `c`. */

/* Index of every field in a permit row (repo.permitArr). */
export const P = {
  name: 0, validText: 1, status: 2, commodity: 3, appName: 4, email: 5, site: 6, item: 7, qty: 8, purpose: 9, stage: 10,
  no: 11, decision: 12, emailed: 13, dir: 14, type: 15, appRef: 16, via: 17, submittedAt: 18, appType: 19, phone: 20,
  idMasked: 21, company: 22, memberRef: 23, from: 24, to: 25, fee: 26, feeStatus: 27, receipt: 28, paidOn: 29,
  conditions: 30, issuedOn: 31, decidedOn: 32, decidedBy: 33, inspDate: 34, inspNotes: 35, inspector: 36, renewalOf: 37,
  location: 38, method: 39, transport: 40, buyer: 41, authority: 42, responsible: 43,
};
const WIDTH = 44;
const APPLICANT_TYPES = ["CPA member", "Non-member", "Contractor / company"];
const OPEN_STAGES = ["Application Received", "Under Review", "Site Inspection", "More Info Needed", "Awaiting Payment", "Approved"];
const CLOSED_STAGES = ["Rejected", "Withdrawn", "Revoked"];
const HELD_STATUSES = ["Valid", "Under Renewal", "Application in progress", "Not Started", "Expired"];
const STAGE_TONE = {
  "Application Received": "warning", "Under Review": "warning", "Site Inspection": "warning", "More Info Needed": "warning",
  "Awaiting Payment": "warning", "Approved": "good", "Issued": "good", "Expired": "critical", "Suspended": "critical",
  "Revoked": "critical", "Rejected": "critical", "Withdrawn": "neutral", "Not Started": "neutral",
};
const FALLBACK_TYPE = { name: "Other", kind: "Permit", prefix: "PMT", item_label: "Item / activity", qty_label: "Quantity", fee: 0, validity_days: 90, requires_inspection: false, conditions: "" };

let TYPES = null;          // permit_types rows, loaded once per session (refreshed after edits)
let lastSync = 0;          // when online applications were last pulled in

const pad = (n, w) => String(n).padStart(w, "0");
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`; };
const addDays = (iso, n) => { const d = new Date((iso || todayIso()) + "T12:00:00"); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`; };
const daysUntil = (iso) => (iso ? Math.round((new Date(iso + "T12:00:00") - new Date(todayIso() + "T12:00:00")) / 86400000) : null);
const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
const blankRow = () => { const r = new Array(WIDTH).fill(""); r[P.status] = "Not Started"; r[P.commodity] = "Other"; r[P.stage] = "Not Started"; return r; };
export const isHeld = (r) => r[P.dir] === "Held";
const issuedRows = (c) => (c.DATA.assets.permits || []).filter((r) => !isHeld(r));
const heldRows = (c) => (c.DATA.assets.permits || []).filter(isHeld);
const typeOf = (r) => (TYPES || []).find((t) => t.name === r[P.type]) || { ...FALLBACK_TYPE, name: r[P.type] || "Other" };

/** The stage to show: an issued permit past its end date is Expired. */
export function shownStage(r) {
  const s = r[P.stage] || "Application Received";
  if (s === "Issued" && isIso(r[P.to]) && daysUntil(r[P.to]) < 0) return "Expired";
  if (s === "Not Started") return "Application Received";
  return s;
}
const expiringSoon = (r, days = 30) => shownStage(r) === "Issued" && isIso(r[P.to]) && daysUntil(r[P.to]) <= days;
/** A licence the CPA holds: Valid / Expiring Soon / Expired from its end date, unless it is in renewal or not started. */
export function heldStatus(r) {
  if (["Under Renewal", "Application in progress", "Not Started"].includes(r[P.status])) return r[P.status];
  const to = isIso(r[P.to]) ? r[P.to] : isIso(r[P.validText]) ? r[P.validText] : "";
  if (to) { const d = daysUntil(to); if (d < 0) return "Expired"; if (d <= 90) return "Expiring Soon"; }
  return r[P.status] === "Expired" ? "Expired" : "Valid";
}
const holderOf = (r) => r[P.company] ? `${r[P.appName]} (${r[P.company]})` : r[P.appName] || "—";
const refOf = (r) => r[P.no] || r[P.appRef] || "—";
function nextNumber(c, col, prefix, width) {
  const yr = new Date().getFullYear(), head = `${prefix}-${yr}-`;
  const nums = (c.DATA.assets.permits || []).filter((r) => String(r[col] || "").startsWith(head)).map((r) => parseInt(String(r[col]).slice(head.length), 10) || 0);
  return head + pad(Math.max(0, ...nums) + 1, width);
}
const fmtRange = (c, r) => (r[P.from] || r[P.to]) ? `${r[P.from] ? c.fmtDay(r[P.from]) : "…"} – ${r[P.to] ? c.fmtDay(r[P.to]) : "…"}` : "";
/** The standard fee for a request: flat fee + fee per unit × the first number in the quantity (e.g. "25 head" → 25). */
const unitsIn = (qty) => { const m = /\d[\d\s,]*(?:\.\d+)?/.exec(String(qty || "")); return m ? parseFloat(m[0].replace(/[\s,]/g, "")) || 0 : 0; };
export const feeFor = (t, qty) => Math.round(((+t.fee || 0) + (+t.fee_per_unit || 0) * unitsIn(qty)) * 100) / 100;
const feeRule = (c, t) => +t.fee_per_unit > 0
  ? `${+t.fee > 0 ? c.fmtR(t.fee) + " + " : ""}${c.fmtR(t.fee_per_unit)} per ${t.unit_name || "unit"}`
  : +t.fee > 0 ? c.fmtR(t.fee) : "No fee";
const preApproval = (r) => ["Application Received", "Under Review", "Site Inspection", "More Info Needed"].includes(shownStage(r));
const stagePill = (c, s) => c.pill(c.esc(s), STAGE_TONE[s] || "neutral");

async function ensureTypes(c) {
  if (TYPES) return TYPES;
  try { TYPES = await c.repo.listPermitTypes(c.orgId); } catch (e) { TYPES = []; }
  return TYPES;
}
const activeTypes = () => (TYPES || []).filter((t) => t.active);

/* ================================================================== the tab === */
export function renderPermitsTab(host, c) {
  if (!TYPES) { host.innerHTML = `<p class="hint">Loading permits…</p>`; ensureTypes(c).then(() => renderPermitsTab(host, c)); return; }
  // pull in applications that arrived online since the page loaded (at most once a minute)
  if (Date.now() - lastSync > 60000) {
    lastSync = Date.now();
    c.repo.mergeNewPermits(c.orgId, c.DATA).then((n) => {
      if (n) { c.toast(`${n} new permit application${n > 1 ? "s" : ""} received online.`); if (host.isConnected) renderPermitsTab(host, c); }
    }).catch(() => {});
  }
  const view = c.SUBTAB.permitView || "issued";
  const iss = issuedRows(c), held = heldRows(c);
  const newN = iss.filter((r) => shownStage(r) === "Application Received").length;
  const heldAlert = held.filter((r) => ["Expired", "Expiring Soon"].includes(heldStatus(r))).length;
  host.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;" role="tablist" aria-label="Permits and licences">
      <button type="button" class="btn${view === "issued" ? " primary" : ""}" data-pv="issued" role="tab" aria-selected="${view === "issued"}">Permits we issue${newN ? ` · ${newN} new` : ""}</button>
      <button type="button" class="btn${view === "held" ? " primary" : ""}" data-pv="held" role="tab" aria-selected="${view === "held"}">Licences we hold${heldAlert ? ` · ${heldAlert} need attention` : ""}</button>
    </div><div id="pm-body"></div>`;
  host.querySelectorAll("[data-pv]").forEach((b) => (b.onclick = () => { c.SUBTAB.permitView = b.dataset.pv; renderPermitsTab(host, c); }));
  const body = host.querySelector("#pm-body");
  (view === "held" ? renderHeld : renderIssued)(body, c, () => renderPermitsTab(host, c));
}

/* ------------------------------------------------------------ permits we issue --- */
function renderIssued(host, c, rerender) {
  const all = issuedRows(c);
  const yr = String(new Date().getFullYear());
  const open = all.filter((r) => OPEN_STAGES.includes(shownStage(r)));
  const active = all.filter((r) => shownStage(r) === "Issued");
  const soon = active.filter((r) => expiringSoon(r));
  const paidYr = all.filter((r) => r[P.feeStatus] === "Paid" && String(r[P.paidOn]).startsWith(yr)).reduce((s, r) => s + (+r[P.fee] || 0), 0);
  const due = all.filter((r) => shownStage(r) === "Awaiting Payment").reduce((s, r) => s + (+r[P.fee] || 0), 0);
  const newN = all.filter((r) => shownStage(r) === "Application Received").length;
  c.mountRegister(host, {
    title: "Permits issued by the CPA",
    hint: "Every application — online or at the office — and the permits issued from them. Click Open for the case file.",
    stats: () => [
      c.statTile("New applications", newN, `${open.length} open in total`, newN ? "warning" : "good"),
      c.statTile("Awaiting payment", all.filter((r) => shownStage(r) === "Awaiting Payment").length, due ? c.fmtR(due) + " outstanding" : "No fees outstanding", due ? "warning" : "good"),
      c.statTile("Active permits", active.length, soon.length ? `${soon.length} expire within 30 days` : "None expiring soon", soon.length ? "warning" : "good"),
      c.statTile("Fees collected " + yr, c.fmtR(paidYr), `${all.filter((r) => String(r[P.issuedOn]).startsWith(yr)).length} issued this year`, ""),
    ],
    bulkKey: "permits-issued", section: "permits", store: () => c.DATA.assets.permits, search: "Search name, ref, permit no., site, species…",
    toggles: [
      { key: "open", label: "Open applications", test: (r) => OPEN_STAGES.includes(shownStage(r)) },
      { key: "active", label: "Active", test: (r) => shownStage(r) === "Issued" },
      { key: "soon", label: "Expiring ≤30 days", test: (r) => expiringSoon(r) },
      { key: "closed", label: "Closed / expired", test: (r) => ["Expired", "Rejected", "Withdrawn", "Revoked", "Suspended"].includes(shownStage(r)) },
    ],
    columns: [{ label: "Ref / permit no." }, { label: "Type" }, { label: "Applicant" }, { label: "Site" }, { label: "Authorised / requested" },
      { label: "Valid" }, { label: "Stage" }, { label: "Fee", cls: "num" }, { label: "Docs" }, { label: "" }],
    rows: () => all.slice().sort((a, b) => String(b[P.submittedAt] || b[P.issuedOn] || "").localeCompare(String(a[P.submittedAt] || a[P.issuedOn] || ""))),
    empty: "No permit applications yet. Share the online application link, or capture one with + New application.",
    cell: (r) => {
      const st = shownStage(r), soonD = expiringSoon(r) ? daysUntil(r[P.to]) : null;
      return [
        `<span class="mono" style="font-weight:600;white-space:nowrap;">${c.esc(refOf(r))}</span>${r[P.no] && r[P.appRef] ? `<div class="hint mono">${c.esc(r[P.appRef])}</div>` : ""}${r[P.via] === "Online" ? `<div class="hint">Online</div>` : ""}`,
        c.esc(r[P.type] || r[P.name] || "—"),
        `<span style="font-weight:600;">${c.esc(holderOf(r))}</span>${r[P.phone] ? `<div class="hint">${c.esc(r[P.phone])}</div>` : ""}`,
        c.esc(r[P.site] || "—"),
        `${c.esc(r[P.item] || "")}${r[P.qty] ? `<div class="hint">${c.esc(r[P.qty])}</div>` : ""}`,
        `<span class="mono">${c.esc(fmtRange(c, r) || "—")}</span>${soonD != null ? `<div class="hint" style="color:var(--status-warning);">${soonD === 0 ? "expires today" : `${soonD} day${soonD === 1 ? "" : "s"} left`}</div>` : ""}`,
        stagePill(c, st),
        r[P.feeStatus] === "Not required" || r[P.fee] === "" || !+r[P.fee] ? `<span class="hint">—</span>` : `<span class="mono" style="white-space:nowrap;">${c.esc(c.fmtR(r[P.fee]))}</span><div class="hint">${c.esc(preApproval(r) ? "if approved" : r[P.feeStatus] || "")}</div>`,
        c.docChip("permit-application", r._id, "Application documents"),
        `<button type="button" class="btn small${st === "Application Received" ? " primary" : ""}" data-pm-open="${c.esc(r._id || "")}" ${r._id ? "" : "disabled"}>Open</button>`,
      ];
    },
    manage: () => openTypes(c, rerender),
    manageLabel: "Permit types & fees",
    rerender,
    extraTools: [
      `<button class="btn primary" data-pm-new type="button">+ New application</button>`,
      `<button class="btn" data-pm-link type="button" title="Link and QR code for people to apply on their phone">Online application link</button>`,
      `<button class="btn" data-pm-form type="button" title="Printable paper application form">Paper form</button>`,
      `<button class="btn" data-pm-csv type="button">Export CSV</button>`,
    ],
  });
  c.wireDocChips(host, all, (r) => `${refOf(r)} — ${r[P.appName] || "applicant"}`);
  host.querySelectorAll("[data-pm-open]").forEach((b) => (b.onclick = () => { const r = all.find((x) => x._id === b.dataset.pmOpen); if (r) openCase(c, r, rerender); }));
  const q = (s) => host.querySelector(s);
  if (q("[data-pm-new]")) q("[data-pm-new]").onclick = () => newApplication(c, rerender);
  if (q("[data-pm-link]")) q("[data-pm-link]").onclick = () => openApplyLink(c);
  if (q("[data-pm-form]")) q("[data-pm-form]").onclick = () => paperForm(c);
  if (q("[data-pm-csv]")) q("[data-pm-csv]").onclick = () => exportCsv(c, all);
}

/* ------------------------------------------------------------ licences we hold --- */
const HELD_EDITOR = (c) => ({
  arr: c.DATA.assets.permits, section: "permits",
  blank: () => { const r = blankRow(); r[P.dir] = "Held"; r[P.status] = "Valid"; return r; },
  fields: (r) => [
    { key: "name", label: "Licence / authorisation (e.g. Water use licence)", type: "text", value: r[P.name], required: true },
    { key: "authority", label: "Issued by (department / authority)", type: "text", value: r[P.authority] },
    { key: "no", label: "Licence / reference number", type: "text", value: r[P.no] },
    { key: "from", label: "Valid from", type: "date", value: isIso(r[P.from]) ? r[P.from] : "" },
    { key: "to", label: "Valid until (leave empty if it doesn't expire)", type: "date", value: isIso(r[P.to]) ? r[P.to] : isIso(r[P.validText]) ? r[P.validText] : "" },
    { key: "status", label: "Status", type: "select", options: HELD_STATUSES, value: HELD_STATUSES.includes(r[P.status]) ? r[P.status] : "Valid" },
    { key: "responsible", label: "Responsible person (renewals, reporting)", type: "text", value: r[P.responsible] },
    { key: "conditions", label: "Conditions & reporting obligations", type: "textarea", value: r[P.conditions] },
    { key: "notes", label: "Notes", type: "textarea", value: r[P.decision] },
  ],
  write: (r, o) => {
    r[P.dir] = "Held"; r[P.name] = o.name; r[P.authority] = o.authority; r[P.no] = o.no; r[P.from] = o.from; r[P.to] = o.to;
    r[P.validText] = o.to || (r[P.validText] && !isIso(r[P.validText]) ? r[P.validText] : ""); r[P.status] = o.status;
    r[P.responsible] = o.responsible; r[P.conditions] = o.conditions; r[P.decision] = o.notes;
  },
});
function renderHeld(host, c, rerender) {
  const rows = heldRows(c);
  const st = rows.map(heldStatus);
  const n = (s) => st.filter((x) => x === s).length;
  const ed = HELD_EDITOR(c);
  c.mountRegister(host, {
    title: "Licences & authorisations the CPA holds", importKey: "permits",
    hint: "Water use, mining, environmental, grazing and other licences issued TO the CPA — with expiry warnings 90 days ahead.",
    stats: () => [
      c.statTile("Licences held", rows.length, "On record", ""),
      c.statTile("Valid", n("Valid"), "", "good"),
      c.statTile("Expiring within 90 days", n("Expiring Soon"), "Start the renewal", n("Expiring Soon") ? "warning" : "good"),
      c.statTile("Expired / not started", n("Expired") + n("Not Started"), "", n("Expired") ? "critical" : "good"),
    ],
    bulkKey: "permits-held", section: "permits", store: () => c.DATA.assets.permits,
    columns: [{ label: "Licence / authorisation" }, { label: "Issued by" }, { label: "Reference" }, { label: "Valid until" }, { label: "Status" }, { label: "Responsible" }, { label: "Docs" }, { label: "" }],
    rows: () => rows,
    empty: "No licences recorded. Add the CPA's water use licence, mining right, environmental authorisations …",
    cell: (r) => {
      const to = isIso(r[P.to]) ? r[P.to] : isIso(r[P.validText]) ? r[P.validText] : "";
      const d = to ? daysUntil(to) : null;
      return [
        `<span style="font-weight:600;">${c.esc(r[P.name])}</span>${r[P.conditions] ? `<div class="hint">${c.esc(String(r[P.conditions]).slice(0, 90))}${String(r[P.conditions]).length > 90 ? "…" : ""}</div>` : ""}`,
        c.esc(r[P.authority] || "—"), `<span class="mono">${c.esc(r[P.no] || "—")}</span>`,
        `<span class="mono">${c.esc(to ? c.fmtDay(to) : r[P.validText] || "—")}</span>${d != null && d >= 0 && d <= 90 ? `<div class="hint" style="color:var(--status-warning);">${d} days left</div>` : ""}`,
        c.statusPill(heldStatus(r)), c.esc(r[P.responsible] || "—"),
        c.docChip("permit-licence", r._id, "Licence documents"),
        c.CAN_EDIT ? `<button type="button" class="btn small" data-ph-edit="${rows.indexOf(r)}">Edit</button>` : "",
      ];
    },
    addNew: { label: "Add licence", editor: () => ed },
    noManage: true,
    rerender,
  });
  c.wireDocChips(host, rows, (r) => r[P.name] || "Licence");
  host.querySelectorAll("[data-ph-edit]").forEach((b) => (b.onclick = () => {
    const r = rows[+b.dataset.phEdit];
    c.openModal("Edit licence — " + (r[P.name] || ""), ed.fields(r), (o) => { ed.write(r, o); c.commit("permits"); rerender(); });
  }));
}

/* ======================================================= new application (office) === */
async function newApplication(c, rerender, prefill) {
  await ensureTypes(c);
  try { await c.repo.mergeNewPermits(c.orgId, c.DATA); } catch (e) {}   // so the APP- number doesn't clash with one sent online
  const types = activeTypes();
  if (!types.length) { c.toast("Add a permit type first (Permit types & fees).", true); return; }
  const p = prefill || blankRow();
  const t0 = typeOf(p).name !== "Other" ? typeOf(p) : types[0];
  c.openModal(prefill ? "Renewal application" : "New permit application", [
    { key: "info", label: "Captured at the office", type: "info", value: "For someone applying in person or on a paper form. Online applications arrive here by themselves." },
    { key: "type", label: "Permit type", type: "select", options: types.map((t) => t.name), value: t0.name },
    { key: "name", label: "Applicant full name", type: "text", value: p[P.appName], required: true },
    { key: "appType", label: "Applicant is", type: "select", options: APPLICANT_TYPES, value: p[P.appType] || "CPA member" },
    { key: "phone", label: "Cell number", type: "tel", value: p[P.phone], required: true },
    { key: "email", label: "E-mail (optional)", type: "email", value: p[P.email] },
    { key: "id", label: "ID number (only the last 4 digits are kept)", type: "text", value: "" },
    { key: "company", label: "Company / contractor name (if any)", type: "text", value: p[P.company] },
    { key: "memberRef", label: "CPA member number (if a member)", type: "text", value: p[P.memberRef] },
    { key: "site", label: "Site / portion / village", type: "text", value: p[P.site], required: true },
    { key: "location", label: "GPS or directions (optional)", type: "text", value: p[P.location] },
    { key: "item", label: "What (species, livestock, material … — see the type)", type: "text", value: p[P.item], required: true },
    { key: "qty", label: "How much / how many", type: "text", value: p[P.qty], required: true },
    { key: "purpose", label: "Purpose", type: "select", options: ["", "Commercial sale", "Own use", "Land clearing", "Community project", "Other"], value: p[P.purpose] },
    { key: "from", label: "Wanted from", type: "date", value: "" },
    { key: "to", label: "Wanted until", type: "date", value: "" },
    { key: "method", label: "Method (how, equipment, timing)", type: "textarea", value: p[P.method] },
    { key: "transport", label: "Transport (vehicle / registration)", type: "text", value: p[P.transport] },
    { key: "buyer", label: "Buyer (if for sale)", type: "text", value: p[P.buyer] },
  ], (o) => {
    const t = types.find((x) => x.name === o.type) || types[0];
    const id = o.id.replace(/\D/g, "");
    if (id && id.length !== 13) { c.toast("An ID number has 13 digits — check it or leave it empty.", true); return false; }
    if (o.from && o.to && o.to < o.from) { c.toast("The end date is before the start date.", true); return false; }
    const r = blankRow();
    Object.assign(r, {
      [P.dir]: "Issued", [P.type]: t.name, [P.commodity]: t.name === "Timber harvesting" ? "Timber" : "Other", [P.name]: `${t.name} — ${o.name}`,
      [P.appRef]: nextNumber(c, P.appRef, "APP", 4), [P.via]: "Office", [P.submittedAt]: new Date().toISOString(), [P.stage]: "Application Received",
      [P.appName]: o.name, [P.appType]: o.appType, [P.phone]: o.phone, [P.email]: o.email, [P.idMasked]: id ? "*********" + id.slice(9) : "",
      [P.company]: o.company, [P.memberRef]: o.memberRef.toUpperCase(), [P.site]: o.site, [P.location]: o.location, [P.item]: o.item, [P.qty]: o.qty,
      [P.purpose]: o.purpose, [P.from]: o.from, [P.to]: o.to, [P.method]: o.method, [P.transport]: o.transport, [P.buyer]: o.buyer,
      [P.fee]: feeFor(t, o.qty), [P.feeStatus]: feeFor(t, o.qty) > 0 ? "Due" : "Not required", [P.renewalOf]: prefill ? prefill[P.renewalOf] : "",
    });
    c.DATA.assets.permits.push(r);
    rerender();
    c.commit("permits").then(() => {
      if (!r._id) return;
      c.repo.addPermitEvent(c.orgId, r._id, { kind: prefill ? "renewal" : "submitted", title: prefill ? `Renewal application captured (renews ${prefill.__renews || "an earlier permit"})` : "Application captured at the office", detail: `${t.name} · ${o.item} · ${o.qty}\nSite: ${o.site}` }).catch(() => {});
      c.toast(`Application ${r[P.appRef]} saved.`);
      openCase(c, r, rerender);
    });
  }, "Save application");
}

/* =============================================================== the case file === */
function stepper(c, r) {
  const t = typeOf(r), st = shownStage(r);
  const steps = ["Received", "Review", ...(t.requires_inspection || r[P.inspDate] ? ["Inspection"] : []), "Approved", ...(+r[P.fee] > 0 ? ["Paid"] : []), "Issued"];
  const reached = {
    Received: true, Review: st !== "Application Received", Inspection: !!r[P.inspDate],
    Approved: ["Approved", "Awaiting Payment", "Issued", "Expired", "Suspended", "Revoked"].includes(st),
    Paid: ["Paid", "Waived"].includes(r[P.feeStatus]), Issued: ["Issued", "Expired", "Suspended", "Revoked"].includes(st),
  };
  const bad = CLOSED_STAGES.includes(st) || ["Suspended", "Expired"].includes(st);
  return `<ol style="display:flex;flex-wrap:wrap;gap:4px;list-style:none;padding:0;margin:10px 0 14px;">${steps.map((s, i) => {
    const on = reached[s];
    return `<li style="display:flex;align-items:center;gap:4px;font-size:12px;"><span style="display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;font-weight:700;font-size:11px;${on ? "background:var(--status-good);color:#fff;" : "border:1.5px solid var(--border);color:var(--ink-muted);"}">${on ? "&#10003;" : i + 1}</span><span style="${on ? "font-weight:600;" : "color:var(--ink-muted);"}">${s}</span>${i < steps.length - 1 ? `<span aria-hidden="true" style="color:var(--ink-muted);margin:0 2px;">&rsaquo;</span>` : ""}</li>`;
  }).join("")}${bad ? `<li style="margin-left:8px;">${stagePill(c, st)}</li>` : ""}</ol>`;
}
function detailsHtml(c, r) {
  const t = typeOf(r), e = c.esc;
  const row = (k, v) => (v || v === 0) && String(v).trim() ? `<dt>${e(k)}</dt><dd>${e(v)}</dd>` : "";
  const dl = (title, inner) => inner ? `<div style="min-width:250px;flex:1 1 250px;"><h4 style="margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:var(--ink-muted);">${title}</h4><dl style="display:grid;grid-template-columns:minmax(80px,38%) minmax(0,1fr);gap:4px 12px;margin:0;font-size:13px;">${inner}</dl></div>` : "";
  return `<style>.pm-case dd{margin:0;font-weight:600;overflow-wrap:anywhere;white-space:pre-line;} .pm-case dt{color:var(--ink-muted);}</style>
  <div class="pm-case" style="display:flex;flex-wrap:wrap;gap:18px;">
    ${dl("Applicant", row("Name", r[P.appName]) + row("Applicant is", r[P.appType]) + row("Company", r[P.company]) + row("Member no.", r[P.memberRef]) + row("Cell", r[P.phone]) + row("E-mail", r[P.email]) + row("ID", r[P.idMasked]))}
    ${dl("Request", row("Type", r[P.type]) + row("Site", r[P.site]) + row("GPS / directions", r[P.location]) + row(t.item_label, r[P.item]) + row(t.qty_label, r[P.qty]) + row("Purpose", r[P.purpose]) + row("Period", fmtRange(c, r)) + row("Method", r[P.method]) + row("Transport", r[P.transport]) + row("Buyer", r[P.buyer]))}
    ${dl("Decision & permit", row("Permit no.", r[P.no]) + row("Decided", [r[P.decidedOn] && c.fmtDay(r[P.decidedOn]), r[P.decidedBy]].filter(Boolean).join(" · ")) + row("Issued on", r[P.issuedOn] && c.fmtDay(r[P.issuedOn])) +
      row("Fee", r[P.fee] === "" ? "" : `${c.fmtR(r[P.fee])} · ${preApproval(r) && r[P.feeStatus] === "Due" ? "payable if approved" : r[P.feeStatus] || ""}${r[P.receipt] ? " · receipt " + r[P.receipt] : ""}${r[P.paidOn] ? " · " + c.fmtDay(r[P.paidOn]) : ""}`) +
      row("Inspection", [r[P.inspDate] && c.fmtDay(r[P.inspDate]), r[P.inspector], r[P.inspNotes]].filter(Boolean).join(" · ")) +
      row("Conditions", r[P.conditions]) + row("Reason given to applicant", r[P.decision]))}
  </div>`;
}
function actionsFor(r) {
  const st = shownStage(r), a = [];
  if (st === "Application Received") a.push(["review", "Start review", "primary"]);
  if (["Application Received", "Under Review", "Site Inspection", "More Info Needed"].includes(st)) {
    if (st === "More Info Needed") a.push(["review", "Info received — resume review", "primary"]);
    a.push(["inspect", "Record site inspection", ""]);
    if (st !== "More Info Needed") a.push(["info", "Ask for more information", ""]);
    a.push(["approve", "Approve", st === "Application Received" ? "" : "primary"], ["reject", "Reject", "danger"], ["withdraw", "Withdrawn", ""]);
  }
  if (st === "Awaiting Payment") a.push(["pay", "Record payment", "primary"], ["waive", "Waive fee", ""], ["reject", "Cancel (reject)", "danger"]);
  if (st === "Approved") a.push(["issue", "Issue permit", "primary"]);
  if (["Issued", "Expired", "Suspended", "Revoked"].includes(st)) a.push(["cert", "Certificate (print / PDF)", st === "Issued" ? "primary" : ""], ["word", "Certificate (Word)", ""]);
  if (st === "Issued") a.push(["return", "Record harvest return / use", ""], ["inspect", "Record inspection", ""], ["violation", "Record violation", ""], ["suspend", "Suspend", "danger"]);
  if (st === "Suspended") a.push(["reinstate", "Reinstate", "primary"], ["revoke", "Revoke", "danger"]);
  if (st === "Issued") a.push(["revoke", "Revoke", "danger"]);
  if (["Issued", "Expired"].includes(st)) a.push(["renew", "Renew", ""]);
  return a;
}
function openCase(c, r, rerender) {
  const e = c.esc, st = shownStage(r);
  const btn = ([k, label, cls]) => `<button type="button" class="btn small${cls ? " " + cls : ""}" data-pa="${k}">${e(label)}</button>`;
  const { scrim, close } = c.govModal(`${r[P.type] || "Permit"} — ${r[P.appName] || ""}`, `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
      ${r[P.appRef] ? `<span class="pill neutral mono">${e(r[P.appRef])}</span>` : ""}${r[P.no] ? `<span class="pill good mono">Permit ${e(r[P.no])}</span>` : ""}
      ${stagePill(c, st)}<span class="hint">${r[P.via] === "Online" ? "Applied online" : "Captured at the office"}${r[P.submittedAt] ? " · " + e(c.fmtDay(r[P.submittedAt])) : ""}</span>
      <span style="margin-left:auto;">${c.docChip("permit-application", r._id, "Application documents")} <span class="hint">documents</span></span>
    </div>
    ${stepper(c, r)}
    ${c.CAN_EDIT ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;">${actionsFor(r).map(btn).join("")}
      ${r[P.phone] ? `<button type="button" class="btn small" data-pa="wa" style="background:#25d366;border-color:#25d366;color:#06361a;">WhatsApp applicant</button>` : ""}
      ${r[P.email] && ["Issued"].includes(st) ? `<button type="button" class="btn small" data-pa="email">${r[P.emailed] ? "Re-email permit" : "Email permit"}</button>` : ""}</div>` : ""}
    ${detailsHtml(c, r)}
    <h4 style="margin:18px 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:var(--ink-muted);">Case history</h4>
    ${c.CAN_EDIT ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;"><input id="pm-note" type="text" placeholder="Add a note to the history…" style="flex:1;min-width:200px;"><button type="button" class="btn small" id="pm-note-add">Add note</button></div>` : ""}
    <div id="pm-hist" class="hint">Loading…</div>`,
    `${c.CAN_EDIT ? `<button class="btn" type="button" data-pa="edit">Edit details</button>` : ""}<button class="btn primary" data-act="close" type="button">Close</button>`, 880);
  const reopen = () => { close(); rerender(); const fresh = c.DATA.assets.permits.find((x) => x === r); if (fresh) openCase(c, fresh, rerender); };
  c.wireDocChips(scrim, [r], () => `${refOf(r)} — ${r[P.appName] || "applicant"}`);
  const hist = scrim.querySelector("#pm-hist");
  const loadHist = () => {
    if (!r._id) { hist.textContent = "Saved changes appear here."; return; }
    c.repo.listPermitEvents(r._id).then((ev) => {
      if (!scrim.isConnected) return;
      hist.classList.remove("hint");
      hist.innerHTML = ev.length ? `<ol style="list-style:none;padding:0;margin:0;">${ev.map((x) => `<li style="padding:7px 0;border-top:1px solid var(--border);font-size:13px;">
        <div style="display:flex;gap:8px;flex-wrap:wrap;"><b>${e(x.title)}</b>${x.quantity ? `<span class="pill neutral">${e(x.quantity)}</span>` : ""}<span class="hint" style="margin-left:auto;">${x.at ? e(new Date(x.at).toLocaleString("en-ZA", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })) : ""}${x.by_name ? " · " + e(x.by_name) : ""}</span></div>
        ${x.detail ? `<div class="hint" style="white-space:pre-line;">${e(x.detail)}</div>` : ""}</li>`).join("")}</ol>` : `<span class="hint">No history yet.</span>`;
    }).catch(() => { hist.textContent = "Couldn't load the history."; });
  };
  loadHist();
  const log = (ev) => (r._id ? c.repo.addPermitEvent(c.orgId, r._id, ev).catch(() => {}) : Promise.resolve());
  const save = (ev) => c.commit("permits").then(() => log(ev)).then(reopen);
  const setStage = (s) => { r[P.stage] = s; r[P.status] = s === "Issued" ? "Valid" : ["Rejected", "Revoked", "Suspended", "Withdrawn"].includes(s) ? s : "Not Started"; };
  const noteAdd = scrim.querySelector("#pm-note-add");
  if (noteAdd) noteAdd.onclick = () => {
    const v = scrim.querySelector("#pm-note").value.trim(); if (!v) return;
    log({ kind: "note", title: "Note", detail: v }).then(() => { scrim.querySelector("#pm-note").value = ""; loadHist(); });
  };
  const t = typeOf(r), me = c.myName();
  const A = {
    review: () => { setStage("Under Review"); save({ kind: "stage", title: "Review started" }); },
    info: () => c.openModal("Ask for more information", [
      { key: "what", label: "What do you need from the applicant? (they see this when they track the application)", type: "textarea", value: "", required: true },
    ], (o) => { setStage("More Info Needed"); r[P.decision] = o.what; save({ kind: "stage", title: "More information requested", detail: o.what }); }, "Save"),
    inspect: () => c.openModal("Site inspection", [
      { key: "date", label: "Date of inspection", type: "date", value: r[P.inspDate] || todayIso(), required: true },
      { key: "by", label: "Inspected by", type: "text", value: r[P.inspector] || me },
      { key: "find", label: "Findings (what was seen, trees counted, GPS …)", type: "textarea", value: "" },
      { key: "out", label: "Outcome", type: "select", options: ["Recommend approval", "Recommend rejection", "Follow-up needed", "Compliant", "Not compliant"], value: shownStage(r) === "Issued" ? "Compliant" : "Recommend approval" },
    ], (o) => {
      r[P.inspDate] = o.date; r[P.inspector] = o.by; r[P.inspNotes] = [o.out, o.find].filter(Boolean).join(" — ");
      if (OPEN_STAGES.includes(shownStage(r))) setStage(o.out === "Follow-up needed" ? "Site Inspection" : "Under Review");
      save({ kind: "inspection", title: `Site inspection — ${o.out}`, detail: [`${c.fmtDay(o.date)}${o.by ? " · " + o.by : ""}`, o.find].filter(Boolean).join("\n") });
    }, "Save inspection"),
    approve: () => {
      const from = isIso(r[P.from]) && r[P.from] >= todayIso() ? r[P.from] : todayIso();
      const to = isIso(r[P.to]) && r[P.to] > from ? r[P.to] : addDays(from, (+t.validity_days || 90) - 1);
      c.openModal("Approve the application", [
        { key: "info", label: "After approval", type: "info", value: feeFor(t, r[P.qty]) > 0 || +r[P.fee] > 0 ? "The application waits for the fee; once it is paid (or waived) you can issue the permit." : "No fee — you can issue the permit straight away." },
        { key: "item", label: `Authorised — ${t.item_label}`, type: "text", value: r[P.item], required: true },
        { key: "qty", label: `Authorised — ${t.qty_label}`, type: "text", value: r[P.qty], required: true },
        { key: "from", label: "Valid from", type: "date", value: from, required: true },
        { key: "to", label: `Valid until (standard: ${t.validity_days} days)`, type: "date", value: to, required: true },
        { key: "fee", label: `Permit fee (R) — standard: ${feeRule(c, t)}; 0 for no fee`, type: "number", value: r[P.fee] === "" ? feeFor(t, r[P.qty]) : r[P.fee] },
        { key: "cond", label: "Conditions (printed on the permit)", type: "textarea", value: r[P.conditions] || t.conditions || "" },
        { key: "by", label: "Approved by (name / committee, resolution no.)", type: "text", value: r[P.decidedBy] || "EXCO / Land Committee" },
      ], (o) => {
        if (o.to < o.from) { c.toast("‘Valid until’ is before ‘Valid from’.", true); return false; }
        let fee = Math.max(0, parseFloat(o.fee) || 0);
        // quantity changed but the fee was left at the old standard amount → use the standard for the new quantity
        if (+t.fee_per_unit > 0 && o.qty !== r[P.qty] && fee === feeFor(t, r[P.qty])) fee = feeFor(t, o.qty);
        Object.assign(r, { [P.item]: o.item, [P.qty]: o.qty, [P.from]: o.from, [P.to]: o.to, [P.validText]: o.to, [P.fee]: fee, [P.conditions]: o.cond,
          [P.decidedBy]: o.by, [P.decidedOn]: todayIso(), [P.decision]: "", [P.feeStatus]: fee > 0 ? (r[P.feeStatus] === "Paid" ? "Paid" : "Due") : "Not required" });
        setStage(fee > 0 && r[P.feeStatus] !== "Paid" ? "Awaiting Payment" : "Approved");
        save({ kind: "stage", title: "Application approved", detail: `${o.item} · ${o.qty}\nValid ${c.fmtDay(o.from)} – ${c.fmtDay(o.to)}${fee ? `\nFee ${c.fmtR(fee)}` : ""}${o.by ? `\nBy ${o.by}` : ""}` });
      }, "Approve");
    },
    reject: () => c.openModal("Reject the application", [
      { key: "why", label: "Reason (the applicant sees this when they track the application)", type: "textarea", value: "", required: true },
      { key: "by", label: "Decided by", type: "text", value: r[P.decidedBy] || "EXCO / Land Committee" },
    ], (o) => { setStage("Rejected"); r[P.decision] = o.why; r[P.decidedBy] = o.by; r[P.decidedOn] = todayIso(); if (r[P.feeStatus] === "Due") r[P.feeStatus] = "Not required"; save({ kind: "stage", title: "Application rejected", detail: o.why }); }, "Reject"),
    withdraw: () => c.confirmModal("Mark this application as withdrawn by the applicant?", () => { setStage("Withdrawn"); if (r[P.feeStatus] === "Due") r[P.feeStatus] = "Not required"; save({ kind: "stage", title: "Application withdrawn" }); }),
    pay: () => c.openModal("Record payment", [
      { key: "amt", label: "Amount received (R)", type: "number", value: r[P.fee] || 0, required: true },
      { key: "date", label: "Date paid", type: "date", value: todayIso(), required: true },
      { key: "rcpt", label: "Receipt / proof of payment no.", type: "text", value: "", required: true },
      { key: "how", label: "Method", type: "select", options: ["Cash", "EFT", "Card", "Other"], value: "EFT" },
      ...(c.canFinance ? [{ key: "fin", label: "Also record it in Finance → Transactions as income?", type: "select", options: ["Yes", "No"], value: "Yes" }] : []),
    ], (o) => {
      const amt = parseFloat(o.amt) || 0;
      Object.assign(r, { [P.feeStatus]: "Paid", [P.paidOn]: o.date, [P.receipt]: o.rcpt, [P.fee]: amt });
      if (shownStage(r) === "Awaiting Payment") setStage("Approved");
      if (o.fin === "Yes" && c.DATA.finProc && Array.isArray(c.DATA.finProc.transactions)) {
        c.DATA.finProc.transactions.push([o.date, `Permit fee — ${r[P.appRef] || ""} ${r[P.type] || ""} (${r[P.appName] || ""})`.replace(/\s+/g, " ").trim(), "Permit fees", "Income", amt, o.how, o.rcpt, false]);
        c.commit("fin_transactions");
      }
      save({ kind: "payment", title: `Fee paid — ${c.fmtR(amt)}`, detail: `${o.how} · receipt ${o.rcpt} · ${c.fmtDay(o.date)}${o.fin === "Yes" ? "\nRecorded in Finance → Transactions" : ""}` });
    }, "Save payment"),
    waive: () => c.openModal("Waive the fee", [{ key: "why", label: "Reason / who approved the waiver", type: "text", value: "", required: true }],
      (o) => { r[P.feeStatus] = "Waived"; setStage("Approved"); save({ kind: "payment", title: "Fee waived", detail: o.why }); }, "Waive"),
    issue: () => {
      const prefix = (t.prefix || "PMT").toUpperCase();
      if (!r[P.no]) r[P.no] = nextNumber(c, P.no, prefix, 3);
      r[P.issuedOn] = todayIso(); setStage("Issued");
      if (!r[P.conditions]) r[P.conditions] = t.conditions || "";
      c.commit("permits").then(() => log({ kind: "issued", title: `Permit ${r[P.no]} issued`, detail: `Valid ${fmtRange(c, r)}` })).then(() => {
        c.toast(`Permit ${r[P.no]} issued — print the certificate or send it to the holder.`); reopen();
      });
    },
    cert: () => certificate(c, r, true),
    word: () => certificate(c, r, false),
    return: () => c.openModal("Harvest return / use report", [
      { key: "date", label: "Date", type: "date", value: todayIso(), required: true },
      { key: "qty", label: `Actually removed / used (${t.qty_label})`, type: "text", value: "", required: true },
      { key: "load", label: "Load / vehicle / destination (optional)", type: "text", value: "" },
      { key: "note", label: "Notes", type: "textarea", value: "" },
    ], (o) => log({ kind: "return", title: "Harvest return / use recorded", quantity: o.qty, detail: [c.fmtDay(o.date), o.load, o.note].filter(Boolean).join("\n") }).then(loadHist), "Save"),
    violation: () => c.openModal("Record a violation", [
      { key: "date", label: "Date", type: "date", value: todayIso(), required: true },
      { key: "what", label: "What happened (over-harvesting, wrong site, no permit on site …)", type: "textarea", value: "", required: true },
      { key: "action", label: "Action taken", type: "select", options: ["Warning given", "Fine issued", "Suspend the permit", "Revoke the permit", "Referred to authorities"], value: "Warning given" },
    ], (o) => {
      if (o.action === "Suspend the permit") setStage("Suspended");
      if (o.action === "Revoke the permit") setStage("Revoked");
      if (o.action.includes("permit")) r[P.decision] = o.what;
      save({ kind: "violation", title: `Violation — ${o.action}`, detail: `${c.fmtDay(o.date)}\n${o.what}` });
    }, "Save"),
    suspend: () => c.openModal("Suspend the permit", [{ key: "why", label: "Reason (the holder sees this)", type: "textarea", value: "", required: true }],
      (o) => { setStage("Suspended"); r[P.decision] = o.why; save({ kind: "stage", title: "Permit suspended", detail: o.why }); }, "Suspend"),
    reinstate: () => { setStage("Issued"); r[P.decision] = ""; save({ kind: "stage", title: "Permit reinstated" }); },
    revoke: () => c.openModal("Revoke the permit", [{ key: "why", label: "Reason (the holder sees this)", type: "textarea", value: "", required: true }],
      (o) => { setStage("Revoked"); r[P.decision] = o.why; save({ kind: "stage", title: "Permit revoked", detail: o.why }); }, "Revoke"),
    renew: () => {
      const p = blankRow();
      [P.type, P.appName, P.appType, P.phone, P.email, P.company, P.memberRef, P.site, P.location, P.item, P.qty, P.purpose, P.method, P.transport, P.buyer].forEach((k) => (p[k] = r[k]));
      p[P.renewalOf] = r._id || ""; p.__renews = r[P.no] || r[P.appRef];
      close(); newApplication(c, rerender, p);
    },
    wa: () => {
      const n = c.waNumber(r[P.phone]); const cpa = c.DATA.cpa.name || "the CPA";
      const s = shownStage(r), first = String(r[P.appName] || "").split(/\s+/)[0];
      const why = r[P.decision] ? `\n\n${r[P.decision]}` : "";
      const msg = s === "Issued" ? `Hello ${first}, your ${r[P.type]} permit ${r[P.no]} from ${cpa} has been issued. It is valid ${fmtRange(c, r)}. Please carry it with you on site.`
        : s === "Awaiting Payment" ? `Hello ${first}, your ${r[P.type]} application ${r[P.appRef]} was approved by ${cpa}. Please pay the permit fee of ${c.fmtR(r[P.fee])} and send proof of payment, quoting ${r[P.appRef]}.`
        : s === "More Info Needed" ? `Hello ${first}, ${cpa} needs more information about your ${r[P.type]} application ${r[P.appRef]}:${why}`
        : s === "Rejected" ? `Hello ${first}, your ${r[P.type]} application ${r[P.appRef]} was not approved by ${cpa}.${why}`
        : ["Suspended", "Revoked"].includes(s) ? `Hello ${first}, your ${r[P.type]} permit ${r[P.no]} has been ${s.toLowerCase()} by ${cpa}.${why}`
        : `Hello ${first}, ${cpa} has received your ${r[P.type]} application ${r[P.appRef]}. Its status is: ${s}. You can track it here: ${applyUrl(c)}`;
      window.open(`https://wa.me/${n}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      log({ kind: "message", title: "WhatsApp message opened", detail: msg }).then(loadHist);
    },
    email: () => c.emailCertificate(r, certificateBody(c, r)).then(reopen).catch(() => {}),
    edit: () => editDetails(c, r, reopen),
  };
  scrim.querySelectorAll("[data-pa]").forEach((b) => (b.onclick = () => { const f = A[b.dataset.pa]; if (f) f(); }));
}
function editDetails(c, r, after) {
  const types = activeTypes();
  c.openModal("Edit permit details", [
    { key: "type", label: "Permit type", type: "select", options: [...new Set([r[P.type], ...types.map((t) => t.name)].filter(Boolean))], value: r[P.type] },
    { key: "name", label: "Applicant", type: "text", value: r[P.appName], required: true },
    { key: "appType", label: "Applicant is", type: "select", options: APPLICANT_TYPES, value: r[P.appType] || "Non-member" },
    { key: "phone", label: "Cell number", type: "tel", value: r[P.phone] },
    { key: "email", label: "E-mail", type: "email", value: r[P.email] },
    { key: "company", label: "Company", type: "text", value: r[P.company] },
    { key: "memberRef", label: "Member number", type: "text", value: r[P.memberRef] },
    { key: "site", label: "Site", type: "text", value: r[P.site] },
    { key: "location", label: "GPS / directions", type: "text", value: r[P.location] },
    { key: "item", label: typeOf(r).item_label, type: "text", value: r[P.item] },
    { key: "qty", label: typeOf(r).qty_label, type: "text", value: r[P.qty] },
    { key: "purpose", label: "Purpose", type: "text", value: r[P.purpose] },
    { key: "from", label: "Valid / wanted from", type: "date", value: isIso(r[P.from]) ? r[P.from] : "" },
    { key: "to", label: "Valid / wanted until", type: "date", value: isIso(r[P.to]) ? r[P.to] : "" },
    { key: "fee", label: "Fee (R)", type: "number", value: r[P.fee] },
    { key: "method", label: "Method", type: "textarea", value: r[P.method] },
    { key: "transport", label: "Transport", type: "text", value: r[P.transport] },
    { key: "buyer", label: "Buyer", type: "text", value: r[P.buyer] },
    { key: "cond", label: "Conditions", type: "textarea", value: r[P.conditions] },
    { key: "no", label: "Permit number (assigned when issued)", type: "text", value: r[P.no] },
  ], (o) => {
    Object.assign(r, { [P.type]: o.type, [P.appName]: o.name, [P.appType]: o.appType, [P.phone]: o.phone, [P.email]: o.email, [P.company]: o.company,
      [P.memberRef]: o.memberRef, [P.site]: o.site, [P.location]: o.location, [P.item]: o.item, [P.qty]: o.qty, [P.purpose]: o.purpose,
      [P.from]: o.from, [P.to]: o.to, [P.validText]: o.to || r[P.validText], [P.fee]: o.fee === "" ? "" : parseFloat(o.fee) || 0,
      [P.method]: o.method, [P.transport]: o.transport, [P.buyer]: o.buyer, [P.conditions]: o.cond, [P.no]: o.no, [P.name]: `${o.type} — ${o.name}` });
    c.commit("permits").then(() => (r._id ? c.repo.addPermitEvent(c.orgId, r._id, { kind: "note", title: "Details edited" }).catch(() => {}) : null)).then(after);
  });
}

/* ================================================================ documents === */
function certificateBody(c, r) {
  const e = c.esc, t = typeOf(r), cpa = e(c.DATA.cpa.name || "the CPA");
  const conds = String(r[P.conditions] || "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const row = (k, v) => `<tr><td style="width:36%;font-weight:600;">${e(k)}</td><td>${e(v || "—")}</td></tr>`;
  return `<div class="cert">
  <h1>${e(r[P.type] || "Permit")} ${t.kind === "Licence" ? "Licence" : "Permit"}</h1>
  <div class="no">${t.kind === "Licence" ? "Licence" : "Permit"} No. ${e(r[P.no] || "")}</div>
  <p>Issued by <b>${cpa}</b> to:</p>
  <table>
    ${row("Holder", holderOf(r))}${row("ID / member no.", [r[P.idMasked], r[P.memberRef]].filter(Boolean).join(" · "))}${row("Contact", [r[P.phone], r[P.email]].filter(Boolean).join(" · "))}
    ${row("Site / portion", [r[P.site], r[P.location]].filter(Boolean).join(" — "))}${row(t.item_label, r[P.item])}${row(t.qty_label, r[P.qty])}
    ${r[P.purpose] ? row("Purpose", r[P.purpose]) : ""}${row("Valid", fmtRange(c, r))}${row("Application ref.", r[P.appRef])}
    ${+r[P.fee] > 0 ? row("Fee", `${c.fmtR(r[P.fee])} — ${r[P.feeStatus]}${r[P.receipt] ? ", receipt " + r[P.receipt] : ""}`) : ""}
  </table>
  <h2 style="margin-top:14pt;">Conditions</h2>
  <ol>${conds.map((x) => `<li>${e(x)}</li>`).join("")}
    <li>This permit is issued under ${cpa}'s own governance and land-management authority. It does <b>not</b> replace any licence or
      authorisation required by law (e.g. the National Forests Act, 84 of 1998, the National Water Act, 36 of 1998, NEMA or provincial
      legislation); the holder remains responsible for obtaining those.</li>
    <li>This permit is personal, may not be transferred, and must be shown on request. ${cpa} may suspend or revoke it for any breach of its conditions.</li>
  </ol>
  <table class="sig" style="margin-top:16pt;"><tr><th>Signature</th><th>Name</th><th>Capacity</th><th>Date issued</th></tr>
    <tr><td>${c.sigImg("chair")}&nbsp;</td><td>${e(c.chairName())}&nbsp;</td><td>Chairperson${r[P.decidedBy] ? ` — ${e(r[P.decidedBy])}` : ""}</td><td>${e(c.fmtDay(r[P.issuedOn] || todayIso()))}</td></tr></table>
</div>`;
}
function certificate(c, r, print) {
  const body = certificateBody(c, r), title = `${r[P.type] || "Permit"} ${r[P.no] || ""}`.trim();
  if (print) { c.printHtmlDoc(title, body); return; }
  c.downloadFile(`${title.replace(/[^\w\- ]+/g, "_")}.doc`, c.permitDocShell(title, c.DATA.cpa.name || "", body, ""), "application/msword");
}
function paperForm(c) {
  const types = activeTypes();
  if (!types.length) { c.toast("Add a permit type first.", true); return; }
  c.openModal("Paper application form", [{ key: "type", label: "Permit type", type: "select", options: types.map((t) => t.name), value: types[0].name }], (o) => {
    const t = types.find((x) => x.name === o.type), e = c.esc;
    const f = (k) => `<tr><td style="width:40%;font-weight:600;">${e(k)}</td><td>&nbsp;</td></tr>`;
    const body = `<h1 style="margin-top:0;">Application: ${e(t.name)} ${t.kind === "Licence" ? "licence" : "permit"}</h1>
      <p class="sub">${e(c.DATA.cpa.name || "")} — fill in and hand in at the CPA office, or apply online: ${e(applyUrl(c, t.id))}</p>
      ${t.description ? `<p>${e(t.description)}</p>` : ""}
      <h2>A — Applicant</h2><table>${f("Full name")}${f("ID number")}${f("Cell number")}${f("E-mail")}${f("CPA member / non-member / contractor")}${f("Company (if any)")}${f("CPA member number (if a member)")}</table>
      <h2>B — Request</h2><table>${f("Site / portion / village")}${f("GPS or directions")}${f(t.item_label)}${f(t.qty_label)}${f("Purpose")}${f("Wanted from – until")}${f("Method (how, equipment, timing)")}${f("Transport (vehicle / registration)")}${f("Buyer (if for sale)")}</table>
      <h2>C — Attach</h2><p>Copy of ID · site map or GPS · any government licence already held${t.requires_inspection ? " · (a site inspection will be done before a decision)" : ""}</p>
      ${+t.fee > 0 || +t.fee_per_unit > 0 ? `<p><b>Permit fee: ${e(feeRule(c, t))}</b> — payable only once the application is approved.</p>` : ""}
      <h2>Declaration</h2><p>I declare that the information above is true, and I will keep to the conditions of any permit issued.</p>
      <table class="sig"><tr><th>Signature</th><th>Date</th></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr></table>
      <h2>Office use</h2><table class="sig"><tr><th>Received by / date</th><th>Application ref. (APP-…)</th><th>Decision / permit no.</th></tr><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></table>`;
    c.printHtmlDoc(`${t.name} application form`, body);
  }, "Print form");
}
function exportCsv(c, rows) {
  const cols = [["Application ref", P.appRef], ["Permit no", P.no], ["Type", P.type], ["Stage", null], ["Applicant", P.appName], ["Applicant is", P.appType],
    ["Company", P.company], ["Member no", P.memberRef], ["Cell", P.phone], ["E-mail", P.email], ["Site", P.site], ["Item", P.item], ["Quantity", P.qty],
    ["Valid from", P.from], ["Valid to", P.to], ["Fee", P.fee], ["Fee status", P.feeStatus], ["Receipt", P.receipt], ["Submitted", P.submittedAt],
    ["Via", P.via], ["Decided by", P.decidedBy], ["Issued on", P.issuedOn]];
  const q = (v) => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  const csv = [cols.map((x) => q(x[0])).join(","), ...rows.map((r) => cols.map(([, k]) => q(k == null ? shownStage(r) : r[k])).join(","))].join("\r\n");
  c.downloadFile(`Permit-register-${todayIso()}.csv`, "﻿" + csv, "text/csv");
}

/* ================================================== the online application link === */
export const applyUrl = (c, typeId) => new URL("apply.html", location.href.replace(/[#?].*$/, "")).href + "#o=" + c.orgId + (typeId ? "&t=" + typeId : "");
function openApplyLink(c) {
  const types = activeTypes().filter((t) => t.online);
  const cpa = c.DATA.cpa.name || "the CPA";
  const { scrim } = c.govModal("Online permit applications", `
    <p class="hint" style="margin:0 0 8px;">Anyone who needs a permit — timber harvesters, firewood sellers, graziers, sand miners … — opens this link on their phone, fills in the form, attaches their ID and gets a reference number to track the application. It arrives here as a <b>new application</b>.${types.length ? "" : " <b>No permit type is offered online yet</b> — switch one on in Permit types &amp; fees."}</p>
    <div class="field"><label for="al-type">Link for</label><select id="al-type"><option value="">All permit types (${types.length})</option>${types.map((t) => `<option value="${c.esc(t.id)}">${c.esc(t.name)} only</option>`).join("")}</select></div>
    <div class="field"><label for="al-url">Link</label><input id="al-url" type="text" readonly></div>
    <div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap;">
      <div id="al-qr" style="width:150px;"></div>
      <div class="field" style="flex:1;min-width:220px;margin:0;"><label for="al-msg">WhatsApp message</label><textarea id="al-msg" rows="7" style="width:100%;"></textarea></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
      <button class="btn primary" id="al-wa" type="button" style="background:#25d366;border-color:#25d366;color:#06361a;">Share on WhatsApp</button>
      <button class="btn" id="al-copy" type="button">Copy link</button><button class="btn" id="al-poster" type="button">Print QR poster</button><button class="btn" id="al-open" type="button">Try it</button>
    </div>`, `<button class="btn" data-act="close" type="button">Close</button>`, 640);
  const $ = (s) => scrim.querySelector(s);
  let qr = "", url = "";
  const paint = () => {
    const tid = $("#al-type").value, t = types.find((x) => x.id === tid);
    url = applyUrl(c, tid);
    $("#al-url").value = url;
    try { qr = c.qrSvg(url, { dark: "#111", light: "#fff", quiet: 2 }); } catch (e) { qr = ""; }
    $("#al-qr").innerHTML = qr ? qr.replace("<svg ", '<svg width="150" height="150" style="border:1px solid var(--border);border-radius:6px;" ') : "";
    $("#al-msg").value = `*${cpa} — ${t ? t.name + " permits" : "permits"}*\n\n${t ? `Anyone who wants to ${t.name.toLowerCase()} on CPA land` : "Anyone who wants to harvest timber, collect firewood, graze, remove sand or use CPA land in any other way"} must apply for a permit first. Apply on your phone here (have your ID ready):\n${url}\n\nYou will get a reference number to track your application. Working without a permit is not allowed.`;
  };
  paint();
  $("#al-type").onchange = paint;
  $("#al-wa").onclick = () => window.open("https://wa.me/?text=" + encodeURIComponent($("#al-msg").value), "_blank", "noopener");
  $("#al-copy").onclick = async () => { try { await navigator.clipboard.writeText(url); c.toast("Link copied."); } catch (e) { $("#al-url").select(); } };
  $("#al-open").onclick = () => window.open(url, "_blank", "noopener");
  $("#al-poster").onclick = () => {
    const t = types.find((x) => x.id === $("#al-type").value);
    c.printHtmlDoc("Apply for a permit", `<div style="text-align:center;">
      <h1 style="font-size:32pt;margin:0 0 4mm;">${c.esc(t ? t.name : "Need a permit?")}</h1>
      <h2 style="background:none;color:inherit;font-size:16pt;">${c.esc(cpa)} — apply on your phone</h2>
      <div style="margin:6mm auto;">${qr.replace("<svg ", '<svg width="380" height="380" ')}</div>
      <p style="font-size:14pt;">Scan the code with your phone camera, fill in the form and keep your reference number.<br>Harvesting, grazing or removing anything from CPA land without a permit is not allowed.</p>
      <p style="font-family:monospace;font-size:9pt;color:#666;word-break:break-all;">${c.esc(url)}</p></div>`);
  };
}

/* ======================================================== permit types & fees === */
function openTypes(c, rerender) {
  ensureTypes(c).then(() => {
    const list = TYPES.slice().sort((a, b) => a.sort - b.sort);
    const { scrim, close } = c.govModal("Permit types & fees", `
      <p class="hint" style="margin:0 0 8px;">What the CPA issues permits for. The fee, validity and conditions are filled in automatically when an application is approved, and the prefix starts the permit number (e.g. <span class="mono">TMB-${new Date().getFullYear()}-001</span>). “Online” types appear on the application form.</p>
      <div class="table-wrap"><table><thead><tr><th>Type</th><th>Prefix</th><th class="num">Fee</th><th class="num">Valid (days)</th><th>Inspection</th><th>Online</th><th>Active</th><th></th></tr></thead>
      <tbody>${list.map((t, i) => `<tr><td><b>${c.esc(t.name)}</b>${t.kind === "Licence" ? ' <span class="hint">licence</span>' : ""}</td><td class="mono">${c.esc(t.prefix)}</td><td class="num mono" style="white-space:nowrap;">${c.esc(feeRule(c, t))}</td><td class="num mono">${t.validity_days}</td>
        <td>${t.requires_inspection ? "Yes" : "—"}</td><td>${t.online ? "Yes" : "—"}</td><td>${t.active ? "Yes" : "No"}</td><td>${c.CAN_EDIT ? `<button type="button" class="btn small" data-te="${i}">Edit</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="8" class="hint">No types yet.</td></tr>`}</tbody></table></div>`,
      `<button class="btn" data-act="close" type="button">Close</button>${c.CAN_EDIT ? `<button class="btn primary" id="te-add" type="button">+ Add permit type</button>` : ""}`, 760);
    const edit = (t) => c.openModal(t ? "Edit permit type — " + t.name : "Add permit type", [
      { key: "name", label: "Name (e.g. Timber harvesting)", type: "text", value: t ? t.name : "", required: true },
      { key: "kind", label: "Called a", type: "select", options: ["Permit", "Licence"], value: t ? t.kind : "Permit" },
      { key: "prefix", label: "Number prefix (2–5 letters)", type: "text", value: t ? t.prefix : "", required: true },
      { key: "description", label: "Short description (shown on the online form)", type: "text", value: t ? t.description || "" : "" },
      { key: "item_label", label: "Label for ‘what’ (e.g. Species, Livestock type, Material)", type: "text", value: t ? t.item_label : "Item / activity", required: true },
      { key: "qty_label", label: "Label for ‘how much’ (e.g. Number of trees, Number of animals)", type: "text", value: t ? t.qty_label : "Quantity", required: true },
      { key: "fee", label: "Flat fee (R) — 0 for none", type: "number", value: t ? t.fee : 0 },
      { key: "fee_per_unit", label: "Plus a fee per unit (R) — e.g. 30 per animal; 0 for none", type: "number", value: t ? t.fee_per_unit || 0 : 0 },
      { key: "unit_name", label: "One unit is called (e.g. animal, tree, load) — the number is taken from the quantity", type: "text", value: t ? t.unit_name || "" : "" },
      { key: "validity_days", label: "Standard validity (days)", type: "number", value: t ? t.validity_days : 90 },
      { key: "requires_inspection", label: "Site inspection before approval?", type: "select", options: ["Yes", "No"], value: t && t.requires_inspection ? "Yes" : "No" },
      { key: "online", label: "Offer on the online application form?", type: "select", options: ["Yes", "No"], value: !t || t.online ? "Yes" : "No" },
      { key: "active", label: "Active (No = retire this type, history is kept)", type: "select", options: ["Yes", "No"], value: !t || t.active ? "Yes" : "No" },
      { key: "conditions", label: "Standard conditions (one per line — printed on the permit)", type: "textarea", value: t ? t.conditions || "" : "" },
    ], (o) => {
      const prefix = o.prefix.toUpperCase().replace(/[^A-Z]/g, "");
      if (prefix.length < 2 || prefix.length > 5) { c.toast("The prefix must be 2–5 letters.", true); return false; }
      if (TYPES.some((x) => x !== t && x.prefix === prefix)) { c.toast(`Prefix ${prefix} is already used.`, true); return false; }
      const body = { ...(t || {}), ...o, prefix, requires_inspection: o.requires_inspection === "Yes", online: o.online === "Yes", active: o.active === "Yes", sort: t ? t.sort : (Math.max(0, ...TYPES.map((x) => x.sort)) + 10) };
      c.repo.savePermitType(c.orgId, body).then(() => { TYPES = null; return ensureTypes(c); })
        .then(() => { c.toast("Permit type saved."); close(); openTypes(c, rerender); rerender(); })
        .catch((e) => c.toast("Couldn't save: " + (e.message || e), true));
    });
    scrim.querySelectorAll("[data-te]").forEach((b) => (b.onclick = () => edit(list[+b.dataset.te])));
    const add = scrim.querySelector("#te-add"); if (add) add.onclick = () => edit(null);
  });
}
