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
const OPEN_STAGES = ["Application Received", "Under Review", "Site Inspection", "More Info Needed", "Awaiting Decision", "Awaiting Payment", "Approved"];
const CLOSED_STAGES = ["Rejected", "Withdrawn", "Revoked"];
const HELD_STATUSES = ["Valid", "Under Renewal", "Application in progress", "Not Started", "Expired"];
const STAGE_TONE = {
  "Application Received": "warning", "Under Review": "warning", "Site Inspection": "warning", "More Info Needed": "warning", "Awaiting Decision": "warning",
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
const preApproval = (r) => ["Application Received", "Under Review", "Site Inspection", "More Info Needed", "Awaiting Decision"].includes(shownStage(r));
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
  ensureSettings(c);
  // pull in applications that arrived online since the page loaded (at most once a minute)
  if (Date.now() - lastSync > 60000) {
    lastSync = Date.now();
    c.repo.mergeNewPermits(c.orgId, c.DATA).then((n) => {
      if (n) { c.toast(`${n} new permit application${n > 1 ? "s" : ""} received online.`); if (host.isConnected) renderPermitsTab(host, c); }
    }).catch(() => {});
  }
  const view = c.SUBTAB.permitView || "flow";
  const iss = issuedRows(c), held = heldRows(c);
  const newN = iss.filter((r) => shownStage(r) === "Application Received").length;
  const heldAlert = held.filter((r) => ["Expired", "Expiring Soon"].includes(heldStatus(r))).length;
  const waiting = iss.filter((r) => OPEN_STAGES.includes(shownStage(r)) || (shownStage(r) === "Issued" && !r._sentAt && r[P.issuedOn] >= addDays(todayIso(), -60))).length;
  host.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;" role="tablist" aria-label="Permits and licences">
      <button type="button" class="btn${view === "flow" ? " primary" : ""}" data-pv="flow" role="tab" aria-selected="${view === "flow"}">Application flow${waiting ? ` · ${waiting} in progress` : ""}</button>
      <button type="button" class="btn${view === "issued" ? " primary" : ""}" data-pv="issued" role="tab" aria-selected="${view === "issued"}">Permits we issue${newN ? ` · ${newN} new` : ""}</button>
      <button type="button" class="btn${view === "held" ? " primary" : ""}" data-pv="held" role="tab" aria-selected="${view === "held"}">Licences we hold${heldAlert ? ` · ${heldAlert} need attention` : ""}</button>
    </div><div id="pm-body"></div>`;
  host.querySelectorAll("[data-pv]").forEach((b) => (b.onclick = () => { c.SUBTAB.permitView = b.dataset.pv; renderPermitsTab(host, c); }));
  const body = host.querySelector("#pm-body");
  ({ held: renderHeld, issued: renderIssued }[view] || renderFlow)(body, c, () => renderPermitsTab(host, c));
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
  c.openModal(prefill ? prefill.__title || "Renewal application" : "New permit application", [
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
    if (prefill && prefill._comp) r._comp = prefill._comp;
    c.DATA.assets.permits.push(r);
    rerender();
    c.commit("permits").then(() => {
      if (!r._id) return;
      if (r._comp) c.repo.setPermitCompartment(r._id, r._comp).catch(() => {});
      c.repo.addPermitEvent(c.orgId, r._id, { kind: prefill && !prefill._comp ? "renewal" : "submitted", title: prefill && !prefill._comp ? `Renewal application (renews ${prefill.__renews || "an earlier permit"})` : "Application captured at the office", detail: `${t.name} · ${o.item} · ${o.qty}\nSite: ${o.site}` }).catch(() => {});
      c.toast(`Application ${r[P.appRef]} saved.`);
      openCase(c, r, rerender);
    });
  }, "Save application");
}

/* =============================================================== the case file === */
function stepper(c, r) {
  const t = typeOf(r), st = shownStage(r);
  const steps = ["Received", "Screening", ...(t.requires_inspection || r[P.inspDate] ? ["Inspection"] : []), "Recommended", "Approved", ...(+r[P.fee] > 0 ? ["Paid"] : []), "Issued", "Sent"];
  const post = ["Approved", "Awaiting Payment", "Issued", "Expired", "Suspended", "Revoked"].includes(st);
  const reached = {
    Received: true, Screening: st !== "Application Received", Inspection: !!r[P.inspDate],
    Recommended: !!(r._screen && r._screen.rec) || st === "Awaiting Decision" || post, Approved: post,
    Paid: ["Paid", "Waived"].includes(r[P.feeStatus]), Issued: ["Issued", "Expired", "Suspended", "Revoked"].includes(st), Sent: !!r._sentAt,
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
  if (st === "Application Received") a.push(["review", "Start screening", "primary"], ["ack", "Acknowledge to applicant", ""]);
  if (["Application Received", "Under Review", "Site Inspection", "More Info Needed"].includes(st)) {
    if (st === "More Info Needed") a.push(["review", "Info received — resume screening", "primary"]);
    if (["Under Review", "Site Inspection"].includes(st)) a.push(["recommend", "Recommend to the committee", "primary"]);
    a.push(["inspect", "Record site inspection", ""]);
    if (st !== "More Info Needed") a.push(["info", "Ask for more information", ""]);
    a.push(["approve", "Approve directly", ""], ["reject", "Reject", "danger"], ["withdraw", "Withdrawn", ""]);
  }
  if (st === "Awaiting Decision") a.push(["approve", "Approve", "primary"], ["reject", "Reject", "danger"], ["back", "Send back to screening", ""], ["withdraw", "Withdrawn", ""]);
  if (st === "Awaiting Payment") a.push(["pay", "Record payment", "primary"], ["waive", "Waive fee", ""], ["reject", "Cancel (reject)", "danger"]);
  if (st === "Approved") a.push(["issue", "Issue permit", "primary"]);
  if (st === "Issued") a.push(["send", r._sentAt ? "Send permit again" : "Send permit to holder", r._sentAt ? "" : "primary"]);
  if (["Issued", "Expired", "Suspended", "Revoked"].includes(st)) a.push(["cert", "Certificate (print / PDF)", ""], ["word", "Certificate (Word)", ""], ["digital", "Digital permit", ""]);
  if (st === "Issued") a.push(["return", "Record harvest return / use", ""], ["inspect", "Record inspection", ""], ["violation", "Record violation", ""], ["suspend", "Suspend", "danger"]);
  if (st === "Suspended") a.push(["reinstate", "Reinstate", "primary"], ["revoke", "Revoke", "danger"]);
  if (st === "Issued") a.push(["revoke", "Revoke", "danger"]);
  if (["Issued", "Expired"].includes(st)) a.push(["renew", "Renew", ""]);
  return a;
}
let CASE_CLOSE = null;     // only one case file open at a time (messages re-open it after sending)
function openCase(c, r, rerender) {
  if (CASE_CLOSE) { try { CASE_CLOSE(); } catch (err) {} CASE_CLOSE = null; }
  const e = c.esc, st = shownStage(r);
  const btn = ([k, label, cls]) => `<button type="button" class="btn small${cls ? " " + cls : ""}" data-pa="${k}">${e(label)}</button>`;
  const { scrim, close } = c.govModal(`${r[P.type] || "Permit"} — ${r[P.appName] || ""}`, `
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
      ${r[P.appRef] ? `<span class="pill neutral mono">${e(r[P.appRef])}</span>` : ""}${r[P.no] ? `<span class="pill good mono">Permit ${e(r[P.no])}</span>` : ""}
      ${stagePill(c, st)}<span class="hint">${r[P.via] === "Online" ? "Applied online" : "Captured at the office"}${r[P.submittedAt] ? " · " + e(c.fmtDay(r[P.submittedAt])) : ""}</span>
      <span style="margin-left:auto;">${c.docChip("permit-application", r._id, "Application documents")} <span class="hint">documents</span></span>
    </div>
    ${stepper(c, r)}
    <p class="hint" style="margin:-6px 0 10px;" id="pm-comp">${r._id ? `Land compartment: <b data-compname>${r._comp ? "…" : "not linked"}</b>${c.CAN_EDIT ? ` · <button type="button" class="linkbtn" data-pa="comp">${r._comp ? "change" : "link to a compartment"}</button>` : ""}` : ""}</p>
    ${r._sentAt ? `<p class="hint" style="margin:-6px 0 10px;">Permit sent to the holder ${e(c.fmtDay(String(r._sentAt).slice(0, 10)))}${r._sentVia ? " by " + e(r._sentVia) : ""}.</p>` : ""}
    ${c.CAN_EDIT ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;">${actionsFor(r).map(btn).join("")}
      ${r[P.phone] ? `<button type="button" class="btn small" data-pa="wa" style="background:#25d366;border-color:#25d366;color:#06361a;">WhatsApp applicant</button>` : ""}
      ${r[P.email] && ["Issued"].includes(st) ? `<button type="button" class="btn small" data-pa="email">${r[P.emailed] ? "Re-email permit" : "Email permit"}</button>` : ""}</div>` : ""}
    <div id="pm-screen"></div>
    ${detailsHtml(c, r)}
    <h4 style="margin:18px 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.5px;color:var(--ink-muted);">Case history</h4>
    ${c.CAN_EDIT ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;"><input id="pm-note" type="text" placeholder="Add a note to the history…" style="flex:1;min-width:200px;"><button type="button" class="btn small" id="pm-note-add">Add note</button></div>` : ""}
    <div id="pm-hist" class="hint">Loading…</div>`,
    `${c.CAN_EDIT ? `<button class="btn" type="button" data-pa="edit">Edit details</button>` : ""}<button class="btn primary" data-act="close" type="button">Close</button>`, 880);
  CASE_CLOSE = close;
  if (r._comp) c.repo.listCompartments(c.orgId).then((l) => { const m = l.find((x) => x.id === r._comp), el = scrim.querySelector("[data-compname]"); if (el) el.textContent = m ? `${m.name}${m.portion ? " (" + m.portion + ")" : ""}` : "not linked"; }).catch(() => {});
  const reopen = () => { if (CASE_CLOSE === close) CASE_CLOSE = null; close(); rerender(); const fresh = c.DATA.assets.permits.find((x) => x === r); if (fresh) openCase(c, fresh, rerender); };
  if ([...OPEN_STAGES.filter((s) => !["Awaiting Payment", "Approved"].includes(s))].includes(st) || (r._screen && (r._screen.rec || r._screen.items))) screeningPanel(c, r, scrim.querySelector("#pm-screen"), reopen);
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
  const save = (ev, tell) => c.commit("permits").then(() => log(ev)).then(reopen).then(() => { if (tell) notifyApplicant(c, r, tell, reopen); });
  const setStage = (s) => { if (r[P.stage] !== s) r._stageAt = new Date().toISOString(); r[P.stage] = s; r[P.status] = s === "Issued" ? "Valid" : ["Rejected", "Revoked", "Suspended", "Withdrawn"].includes(s) ? s : "Not Started"; };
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
    ], (o) => { setStage("More Info Needed"); r[P.decision] = o.what; save({ kind: "stage", title: "More information requested", detail: o.what }, "info"); }, "Save"),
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
      const rec = r._screen && r._screen.rec;
      c.openModal("Approve the application", [
        ...(rec ? [{ key: "rec", label: "Recommendation", type: "info", value: `${rec.decision}${rec.by ? " — " + rec.by : ""}${rec.notes ? ": " + rec.notes : ""}` }] : []),
        { key: "info", label: "After approval", type: "info", value: feeFor(t, r[P.qty]) > 0 || +r[P.fee] > 0 ? "The application waits for the fee; once it is paid (or waived) you can issue the permit." : "No fee — you can issue the permit straight away." },
        { key: "item", label: `Authorised — ${t.item_label}`, type: "text", value: r[P.item], required: true },
        { key: "qty", label: `Authorised — ${t.qty_label}`, type: "text", value: r[P.qty], required: true },
        { key: "from", label: "Valid from", type: "date", value: from, required: true },
        { key: "to", label: `Valid until (standard: ${t.validity_days} days)`, type: "date", value: to, required: true },
        { key: "fee", label: `Permit fee (R) — standard: ${feeRule(c, t)}; 0 for no fee`, type: "number", value: r[P.fee] === "" ? feeFor(t, r[P.qty]) : r[P.fee] },
        { key: "cond", label: "Conditions (printed on the permit)", type: "textarea", value: r[P.conditions] || t.conditions || "" },
        { key: "by", label: "Approved by (name / committee, resolution no.)", type: "text", value: r[P.decidedBy] || (SETTINGS && SETTINGS.approver) || "EXCO / Land Committee" },
      ], (o) => {
        if (o.to < o.from) { c.toast("‘Valid until’ is before ‘Valid from’.", true); return false; }
        let fee = Math.max(0, parseFloat(o.fee) || 0);
        // quantity changed but the fee was left at the old standard amount → use the standard for the new quantity
        if (+t.fee_per_unit > 0 && o.qty !== r[P.qty] && fee === feeFor(t, r[P.qty])) fee = feeFor(t, o.qty);
        Object.assign(r, { [P.item]: o.item, [P.qty]: o.qty, [P.from]: o.from, [P.to]: o.to, [P.validText]: o.to, [P.fee]: fee, [P.conditions]: o.cond,
          [P.decidedBy]: o.by, [P.decidedOn]: todayIso(), [P.decision]: "", [P.feeStatus]: fee > 0 ? (r[P.feeStatus] === "Paid" ? "Paid" : "Due") : "Not required" });
        setStage(fee > 0 && r[P.feeStatus] !== "Paid" ? "Awaiting Payment" : "Approved");
        save({ kind: "stage", title: "Application approved", detail: `${o.item} · ${o.qty}\nValid ${c.fmtDay(o.from)} – ${c.fmtDay(o.to)}${fee ? `\nFee ${c.fmtR(fee)}` : ""}${o.by ? `\nBy ${o.by}` : ""}` },
          shownStage(r) === "Awaiting Payment" ? "payment" : "approved");
      }, "Approve");
    },
    reject: () => c.openModal("Reject the application", [
      { key: "why", label: "Reason (the applicant sees this when they track the application)", type: "textarea", value: "", required: true },
      { key: "by", label: "Decided by", type: "text", value: r[P.decidedBy] || (SETTINGS && SETTINGS.approver) || "EXCO / Land Committee" },
    ], (o) => { setStage("Rejected"); r[P.decision] = o.why; r[P.decidedBy] = o.by; r[P.decidedOn] = todayIso(); if (r[P.feeStatus] === "Due") r[P.feeStatus] = "Not required"; save({ kind: "stage", title: "Application rejected", detail: o.why }, "rejected"); }, "Reject"),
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
        c.toast(`Permit ${r[P.no]} issued.`); reopen(); notifyApplicant(c, r, "issued", reopen);
      });
    },
    ack: () => notifyApplicant(c, r, "received", reopen),
    recommend: () => {
      const done = CHECKS.filter(([k]) => r._screen && r._screen.items && r._screen.items[k]).length;
      c.openModal("Recommend to the committee", [
        { key: "info", label: "", type: "info", value: done === CHECKS.length ? "Screening is complete." : `Screening: ${done} of ${CHECKS.length} checks ticked — tick and save the screening first if you can.` },
        { key: "dec", label: "Recommendation", type: "select", options: ["Approve", "Approve with changes", "Reject"], value: "Approve" },
        { key: "notes", label: "Reasons, and any changes or conditions you suggest", type: "textarea", value: "" },
        { key: "by", label: "Recommended by", type: "text", value: c.myName() || "" },
      ], (o) => {
        const sc = { ...(r._screen || {}), rec: { decision: o.dec, notes: o.notes.trim(), by: o.by.trim(), at: new Date().toISOString() } };
        const go = () => { r._screen = sc; setStage("Awaiting Decision"); save({ kind: "stage", title: `Recommended: ${o.dec}`, detail: [o.notes.trim(), o.by.trim() && "By " + o.by.trim()].filter(Boolean).join("\n") }); };
        (r._id ? c.repo.savePermitScreening(r._id, sc) : Promise.resolve()).then(go).catch((err) => c.toast("Couldn't save: " + (err.message || err), true));
      }, "Send for decision");
    },
    back: () => c.openModal("Send back to screening", [{ key: "why", label: "What still needs checking?", type: "textarea", value: "", required: true }],
      (o) => { setStage("Under Review"); save({ kind: "stage", title: "Sent back to screening", detail: o.why }); }, "Send back"),
    send: () => notifyApplicant(c, r, "issued", reopen),
    comp: () => pickCompartment(c, r, reopen),
    digital: () => ensureMeta(c, r).then(() => { const u = digitalUrl(r); if (u) window.open(u, "_blank", "noopener"); else c.toast("Save the permit first.", true); }),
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
      (o) => { setStage("Suspended"); r[P.decision] = o.why; save({ kind: "stage", title: "Permit suspended", detail: o.why }, "suspended"); }, "Suspend"),
    reinstate: () => { setStage("Issued"); r[P.decision] = ""; save({ kind: "stage", title: "Permit reinstated" }); },
    revoke: () => c.openModal("Revoke the permit", [{ key: "why", label: "Reason (the holder sees this)", type: "textarea", value: "", required: true }],
      (o) => { setStage("Revoked"); r[P.decision] = o.why; save({ kind: "stage", title: "Permit revoked", detail: o.why }, "revoked"); }, "Revoke"),
    renew: () => {
      const p = blankRow();
      [P.type, P.appName, P.appType, P.phone, P.email, P.company, P.memberRef, P.site, P.location, P.item, P.qty, P.purpose, P.method, P.transport, P.buyer].forEach((k) => (p[k] = r[k]));
      p[P.renewalOf] = r._id || ""; p.__renews = r[P.no] || r[P.appRef];
      close(); newApplication(c, rerender, p);
    },
    wa: () => {
      const st0 = shownStage(r), kind = { "More Info Needed": "info", "Awaiting Payment": "payment", Approved: "approved", Rejected: "rejected", Issued: "issued", Suspended: "suspended", Revoked: "revoked", "Application Received": "received" }[st0];
      if (kind) { notifyApplicant(c, r, kind, reopen); return; }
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
  ${digitalUrl(r) && c.qrSvg ? (() => { let q = ""; try { q = c.qrSvg(digitalUrl(r), { dark: "#111", light: "#fff", quiet: 1 }); } catch (err) {} return q ? `<table style="margin-top:12pt;border:0;"><tr><td style="width:30mm;border:0;padding:0;">${q.replace("<svg ", '<svg width="104" height="104" ')}</td><td style="border:0;font-size:9.5pt;">Scan to check that this permit is genuine and valid today, or open:<br><span style="font-family:monospace;font-size:8pt;word-break:break-all;">${e(digitalUrl(r))}</span></td></tr></table>` : ""; })() : ""}
  <table class="sig" style="margin-top:16pt;"><tr><th>Signature</th><th>Name</th><th>Capacity</th><th>Date issued</th></tr>
    <tr><td>${c.sigImg("chair")}&nbsp;</td><td>${e(c.chairName())}&nbsp;</td><td>Chairperson${r[P.decidedBy] ? ` — ${e(r[P.decidedBy])}` : ""}</td><td>${e(c.fmtDay(r[P.issuedOn] || todayIso()))}</td></tr></table>
</div>`;
}
function certificate(c, r, print, metaTried) {
  if (!r._vt && r._id && !metaTried) { ensureMeta(c, r).then(() => certificate(c, r, print, true)); return; }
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

/* ============================================================ the application flow ===
   What happens after an application arrives — one map, one board:
     1 Received ─ 2 Screening ─ 3 Site inspection* ─ 4 Decision ─ 5 Payment* ─ 6 Issue ─ 7 Send to holder
   (* only when the permit type needs an inspection / carries a fee). "More info needed" loops back into
   screening; Rejected / Withdrawn leave the flow. Each column has a target number of days; a card that has
   been in its stage longer shows as overdue. After every step that matters to the applicant, staff are offered
   a ready-written message (WhatsApp Business, WhatsApp chat, e-mail); members with portal notifications on are
   told automatically. Issued permits go to the holder as a digital permit (permit.html#v=…) whose QR code
   anyone can scan on site to check it is valid today. */
const FLOW = [
  { key: "new", label: "Received", hint: "Log & acknowledge", stages: ["Application Received"], target: 3 },
  { key: "screen", label: "Screening", hint: "Checklist · ask for missing info", stages: ["Under Review", "More Info Needed"], target: 7 },
  { key: "inspect", label: "Site inspection", hint: "When the type needs it", stages: ["Site Inspection"], target: 14 },
  { key: "decide", label: "Decision", hint: "Recommendation → committee decides", stages: ["Awaiting Decision"], target: 14 },
  { key: "pay", label: "Payment", hint: "Approval letter · fee paid or waived", stages: ["Awaiting Payment"], target: 30 },
  { key: "issue", label: "Issue", hint: "Permit no. + certificate", stages: ["Approved"], target: 2 },
  { key: "send", label: "Send to holder", hint: "Digital permit by WhatsApp / e-mail", test: (r) => shownStage(r) === "Issued" && !r._sentAt, target: 2 },
];
const inFlowCol = (f, r) => (f.test ? f.test(r) : f.stages.includes(shownStage(r)));
const daysInStage = (r) => { const t = Date.parse(r._stageAt || r[P.submittedAt] || ""); return isNaN(t) ? 0 : Math.max(0, Math.floor((Date.now() - t) / 86400000)); };
export const digitalUrl = (r) => (r && r._vt ? new URL("permit.html", location.href.replace(/[#?].*$/, "")).href + "#v=" + r._vt : "");
let SETTINGS = null, WA = null;
async function ensureSettings(c) {
  if (!SETTINGS) { try { SETTINGS = await c.repo.getPermitSettings(c.orgId); } catch (e) { SETTINGS = { payment_instructions: "", approver: "EXCO / Land Committee" }; } }
  return SETTINGS;
}
async function waStatus(c) {
  if (!WA) { try { WA = await c.repo.whatsappStatus(c.orgId); } catch (e) { WA = { connected: false }; } }
  return WA;
}
async function ensureMeta(c, r) {
  if (r._vt || !r._id) return r;
  try { const m = await c.repo.getPermitMeta(r._id); if (m) c.repo.permitMeta(r, m); } catch (e) {}
  return r;
}

function renderFlow(host, c, rerender) {
  const all = issuedRows(c), e = c.esc;
  const cols = FLOW.filter((f) => f.key !== "inspect" || all.some((r) => inFlowCol(f, r)) || (TYPES || []).some((t) => t.active && t.requires_inspection));
  const recentClosed = all.filter((r) => ["Rejected", "Withdrawn"].includes(shownStage(r)) && daysInStage(r) <= 30).length;
  const issued30 = all.filter((r) => ["Issued", "Expired", "Suspended", "Revoked"].includes(shownStage(r)) && String(r[P.issuedOn]) >= addDays(todayIso(), -30)).length;
  const ready = all.filter((r) => inFlowCol(FLOW[6], r));
  const card = (r, f) => {
    const d = daysInStage(r), late = d > f.target, st = shownStage(r);
    const sub = st === "More Info Needed" ? "Waiting for the applicant" : st === "Awaiting Payment" ? `${c.fmtR(r[P.fee])} due` : f.key === "send" ? `Permit ${r[P.no]}` : st === "Awaiting Decision" && r._screen && r._screen.rec ? `Recommended: ${r._screen.rec.decision}` : "";
    return `<button type="button" class="pf-card" data-pf-open="${e(r._id || "")}" ${r._id ? "" : "disabled"}>
      <span class="pf-top"><span class="mono">${e(r[P.appRef] || refOf(r))}</span><span class="pf-days${late ? " late" : ""}" title="Days in this stage (target ${f.target})">${d}d</span></span>
      <b>${e(holderOf(r))}</b><span class="hint">${e(r[P.type] || "")}${r[P.qty] ? " · " + e(r[P.qty]) : ""}</span>${sub ? `<span class="pf-sub">${e(sub)}</span>` : ""}</button>`;
  };
  host.innerHTML = `<style>
    .pf-map{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 2px;}
    .pf-step{flex:1 1 120px;min-width:110px;position:relative;padding:10px 12px 10px 16px;background:var(--surface-2);border-radius:8px;cursor:pointer;border:1.5px solid transparent;text-align:left;font:inherit;color:inherit;}
    .pf-step:hover{border-color:var(--border);} .pf-step b{display:block;font-size:22px;line-height:1.1;} .pf-step .n{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-muted);}
    .pf-step .h{font-size:11.5px;color:var(--ink-muted);display:block;margin-top:2px;} .pf-step.hot{background:color-mix(in srgb,var(--status-warning) 14%,var(--surface-2));}
    .pf-board{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(168px,1fr);gap:10px;overflow-x:auto;padding-bottom:6px;margin-top:14px;}
    .pf-col{background:var(--surface-2);border-radius:10px;padding:10px;min-height:120px;display:flex;flex-direction:column;gap:8px;}
    .pf-col h4{margin:0;font-size:13px;display:flex;justify-content:space-between;gap:6px;align-items:center;}
    .pf-card{display:flex;flex-direction:column;gap:2px;text-align:left;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:8px 10px;cursor:pointer;font:inherit;color:inherit;}
    .pf-card:hover{border-color:var(--brand,#1F3864);} .pf-top{display:flex;justify-content:space-between;font-size:12px;}
    .pf-days{font-size:11px;font-weight:700;padding:0 6px;border-radius:999px;background:var(--surface-2);} .pf-days.late{background:var(--status-critical);color:#fff;}
    .pf-sub{font-size:12px;color:var(--status-warning);font-weight:600;}
  </style>
  <div class="card">
    <div class="card-head"><div><h3>Application flow</h3><span class="hint">What happens to every application until the permit is in the holder's hands. Click a step to jump to it; open a card for its case file.</span></div>
      ${c.CAN_EDIT ? `<div style="display:flex;gap:6px;flex-wrap:wrap;"><button type="button" class="btn primary" data-pf-new>+ New application</button><button type="button" class="btn" data-pf-link>Online application link</button><button type="button" class="btn" data-pf-set>Approval &amp; payment settings</button></div>` : ""}</div>
    <div class="pf-map" role="list">${cols.map((f, i) => { const n = all.filter((r) => inFlowCol(f, r)).length, late = all.filter((r) => inFlowCol(f, r) && daysInStage(r) > f.target).length;
      return `<button type="button" role="listitem" class="pf-step${n ? " hot" : ""}" data-pf-jump="${f.key}"><span class="n">${i + 1} · ${e(f.label)}</span><b>${n}</b><span class="h">${e(f.hint)}${late ? ` · <span style="color:var(--status-critical);font-weight:700;">${late} overdue</span>` : ""}</span></button>`; }).join("")}</div>
    <p class="hint" style="margin:8px 0 0;">Last 30 days: ${issued30} issued · ${recentClosed} rejected or withdrawn. After issue the permit is monitored in <b>Permits we issue</b> (harvest returns, inspections, violations, renewals).</p>
  </div>
  <div class="pf-board">${cols.map((f) => { const rows = all.filter((r) => inFlowCol(f, r)).sort((a, b) => daysInStage(b) - daysInStage(a));
    return `<section class="pf-col" id="pf-col-${f.key}"><h4><span>${e(f.label)}</span><span class="pill neutral">${rows.length}</span></h4>
      <span class="hint" style="font-size:11.5px;margin-top:-4px;">Target: ${f.target} day${f.target === 1 ? "" : "s"}</span>
      ${f.key === "send" && rows.length && c.CAN_EDIT ? `<button type="button" class="btn small primary" data-pf-sendall>Send all ${rows.length} to holders</button>` : ""}
      ${rows.map((r) => card(r, f)).join("") || `<span class="hint">Nothing here.</span>`}</section>`; }).join("")}</div>`;
  const q = (s) => host.querySelector(s);
  host.querySelectorAll("[data-pf-open]").forEach((b) => (b.onclick = () => { const r = all.find((x) => x._id === b.dataset.pfOpen); if (r) openCase(c, r, rerender); }));
  host.querySelectorAll("[data-pf-jump]").forEach((b) => (b.onclick = () => { const col = q("#pf-col-" + b.dataset.pfJump); if (col) { col.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" }); col.style.outline = "2px solid var(--brand,#1F3864)"; setTimeout(() => (col.style.outline = ""), 1200); } }));
  if (q("[data-pf-new]")) q("[data-pf-new]").onclick = () => newApplication(c, rerender);
  if (q("[data-pf-link]")) q("[data-pf-link]").onclick = () => openApplyLink(c);
  if (q("[data-pf-set]")) q("[data-pf-set]").onclick = () => settingsModal(c);
  if (q("[data-pf-sendall]")) q("[data-pf-sendall]").onclick = () => sendAll(c, ready, rerender);
}

function settingsModal(c) {
  ensureSettings(c).then((s) => c.openModal("Approval & payment settings", [
    { key: "info", label: "", type: "info", value: "Used in the approval message to successful applicants and on the approval form." },
    { key: "approver", label: "Who decides on applications (default on the approval form)", type: "text", value: s.approver || "EXCO / Land Committee" },
    { key: "pay", label: "How to pay the permit fee (bank details, reference to use, where to pay cash)", type: "textarea", value: s.payment_instructions || "" },
  ], (o) => {
    const patch = { approver: o.approver.trim() || "EXCO / Land Committee", payment_instructions: o.pay.trim() };
    c.repo.savePermitSettings(c.orgId, patch).then(() => { SETTINGS = { ...s, ...patch }; c.toast("Settings saved."); }).catch((err) => c.toast("Couldn't save: " + (err.message || err), true));
  }, "Save"));
}

/* ---- screening: automatic facts + the reviewer's checklist (saved in permits.screening) ---- */
const CHECKS = [
  ["identity", "Applicant's identity confirmed (ID seen or copy on file)"],
  ["site", "The site is CPA land and the activity is allowed there"],
  ["amount", "The quantity is sustainable and within the CPA's limits"],
  ["method", "Method, timing and transport are acceptable"],
  ["standing", "No unpaid fines, violations or disputes with the applicant"],
  ["statutory", "Government licence checked where the law needs one (e.g. forestry, water, mining)"],
];
function screeningFacts(c, r) {
  const facts = [], d9 = (s) => String(s || "").replace(/\D/g, "").slice(-9);
  if (r[P.memberRef]) {
    const m = (c.DATA.beneficiaryCentre && c.DATA.beneficiaryCentre.register || []).find((b) => String(b[0] || "").toUpperCase() === String(r[P.memberRef]).toUpperCase());
    facts.push(m ? [m[9] === "Verified" ? "good" : "warning", `Member ${r[P.memberRef]} is on the register: ${m[1]} — ${m[9] || "Pending"}${m[8] && m[8] !== "Active" ? `, ${m[8]}` : ""}`]
      : ["critical", `Member number ${r[P.memberRef]} is not on the register`]);
  } else if (r[P.appType] === "CPA member") facts.push(["warning", "Says they are a CPA member but gave no member number"]);
  const mine = issuedRows(c).filter((x) => x !== r && ((d9(r[P.phone]) && d9(x[P.phone]) === d9(r[P.phone])) || (r[P.memberRef] && x[P.memberRef] === r[P.memberRef])));
  const bad = mine.filter((x) => ["Revoked", "Suspended"].includes(shownStage(x)));
  if (mine.length) facts.push([bad.length ? "critical" : "neutral", `${mine.length} earlier application${mine.length > 1 ? "s" : ""} by this applicant${bad.length ? ` — ${bad.length} suspended or revoked` : ""}`]);
  else facts.push(["neutral", "First application by this applicant"]);
  const site = String(r[P.site] || "").trim().toLowerCase();
  const overlap = site ? issuedRows(c).filter((x) => x !== r && x[P.type] === r[P.type] && String(x[P.site] || "").trim().toLowerCase() === site && ["Issued", ...OPEN_STAGES].includes(shownStage(x))) : [];
  if (overlap.length) facts.push(["warning", `${overlap.length} other open or active ${r[P.type] || "permit"}${overlap.length > 1 ? "s" : ""} on the same site (${overlap.map((x) => refOf(x)).join(", ")})`]);
  const t = typeOf(r);
  if (t.requires_inspection) facts.push([r[P.inspDate] ? "good" : "warning", r[P.inspDate] ? `Site inspected ${c.fmtDay(r[P.inspDate])}` : "This permit type needs a site inspection before a decision"]);
  if (+t.fee > 0 || +t.fee_per_unit > 0) facts.push(["neutral", `Standard fee for this request: ${c.fmtR(feeFor(t, r[P.qty]))} (${feeRule(c, t)})`]);
  return facts;
}
function screeningPanel(c, r, host, onChange) {
  const e = c.esc, sc = r._screen || {}, items = sc.items || {}, st = shownStage(r);
  const editable = c.CAN_EDIT && ["Application Received", "Under Review", "Site Inspection", "More Info Needed"].includes(st);
  const done = CHECKS.filter(([k]) => items[k]).length;
  const tone = { good: "var(--status-good)", warning: "var(--status-warning)", critical: "var(--status-critical)", neutral: "var(--ink-muted)" };
  host.innerHTML = `<div style="border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin:0 0 14px;">
    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center;"><h4 style="margin:0;font-size:13px;">Screening ${c.pill(`${done} of ${CHECKS.length}`, done === CHECKS.length ? "good" : "warning")}</h4>
      ${sc.by ? `<span class="hint">Last saved by ${e(sc.by)}${sc.at ? " · " + e(c.fmtDay(String(sc.at).slice(0, 10))) : ""}</span>` : ""}</div>
    <ul style="list-style:none;padding:0;margin:8px 0;font-size:13px;" id="sc-facts">${screeningFacts(c, r).map(([t, txt]) => `<li style="display:flex;gap:8px;padding:2px 0;"><span aria-hidden="true" style="color:${tone[t]};font-weight:700;">●</span>${e(txt)}</li>`).join("")}
      <li style="display:flex;gap:8px;padding:2px 0;" id="sc-docs"><span aria-hidden="true" style="color:var(--ink-muted);font-weight:700;">●</span><span class="hint">Checking attachments…</span></li></ul>
    <div style="display:grid;gap:4px;">${CHECKS.map(([k, label]) => `<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;"><input type="checkbox" data-sc="${k}"${items[k] ? " checked" : ""}${editable ? "" : " disabled"}> ${e(label)}</label>`).join("")}</div>
    <textarea id="sc-notes" rows="2" placeholder="Screening notes (who you spoke to, what was checked)…" style="width:100%;margin-top:8px;"${editable ? "" : " disabled"}>${e(sc.notes || "")}</textarea>
    ${editable ? `<div style="margin-top:6px;"><button type="button" class="btn small" id="sc-save">Save screening</button> <span class="hint" id="sc-msg"></span></div>` : ""}
    ${sc.rec ? `<div style="margin-top:10px;padding:8px 10px;border-radius:8px;background:var(--surface-2);font-size:13px;"><b>Recommendation: ${e(sc.rec.decision)}</b>${sc.rec.by ? ` — ${e(sc.rec.by)}` : ""}${sc.rec.at ? ` · ${e(c.fmtDay(String(sc.rec.at).slice(0, 10)))}` : ""}${sc.rec.notes ? `<div class="hint" style="white-space:pre-line;">${e(sc.rec.notes)}</div>` : ""}</div>` : ""}
  </div>`;
  if (r._id) c.repo.countPermitDocs(r._id).then((n) => { const li = host.querySelector("#sc-docs"); if (li) li.innerHTML = `<span aria-hidden="true" style="color:${n ? tone.good : tone.warning};font-weight:700;">●</span>${n ? `${n} document${n > 1 ? "s" : ""} attached` : "No documents attached (ID copy, site map …)"}`; }).catch(() => {});
  const sv = host.querySelector("#sc-save");
  if (sv) sv.onclick = () => {
    const next = { ...sc, items: {}, notes: host.querySelector("#sc-notes").value.trim(), at: new Date().toISOString(), by: c.myName() || sc.by || "" };
    host.querySelectorAll("[data-sc]").forEach((x) => { if (x.checked) next.items[x.dataset.sc] = true; });
    sv.disabled = true;
    c.repo.savePermitScreening(r._id, next).then(() => {
      r._screen = next; const n = Object.keys(next.items).length;
      c.repo.addPermitEvent(c.orgId, r._id, { kind: "screening", title: `Screening saved — ${n} of ${CHECKS.length} checks`, detail: next.notes }).catch(() => {});
      if (onChange) onChange(); else { sv.disabled = false; host.querySelector("#sc-msg").textContent = "Saved."; }
    }).catch((err) => { sv.disabled = false; host.querySelector("#sc-msg").textContent = "Couldn't save: " + (err.message || err); });
  };
}

/* ---- messages to the applicant ---- */
function messageFor(c, r, kind, settings) {
  const cpa = c.DATA.cpa.name || "the CPA", first = String(r[P.appName] || "").trim().split(/\s+/)[0] || "there";
  const ref = r[P.appRef] || refOf(r), type = r[P.type] || "permit", why = r[P.decision] ? `\n\n${r[P.decision]}` : "";
  const track = applyUrl(c) + "&track";
  switch (kind) {
    case "received": return `Hello ${first}, ${cpa} has received your ${type} application. Your reference is ${ref}. You can track it here: ${track}`;
    case "info": return `Hello ${first}, ${cpa} needs more information about your ${type} application ${ref}:${why}\n\nPlease reply to this message or bring it to the CPA office.`;
    case "approved": return `Good news, ${first}! Your ${type} application ${ref} has been approved by ${cpa}. Your permit will be issued shortly — please do not start before you receive it.`;
    case "payment": return `Good news, ${first}! Your ${type} application ${ref} has been approved by ${cpa}.\n\nPermit fee: ${c.fmtR(r[P.fee])}.${settings && settings.payment_instructions ? `\nHow to pay: ${settings.payment_instructions}` : ""}\nPlease quote ${ref} and send us your proof of payment. Your permit is issued as soon as the payment is received. Do not start before you receive your permit.`;
    case "rejected": return `Hello ${first}, we are sorry — your ${type} application ${ref} was not approved by ${cpa}.${why}\n\nYou are welcome to contact the CPA office about it.`;
    case "issued": return `Hello ${first}, your ${type} permit ${r[P.no]} from ${cpa} has been issued.\nValid: ${fmtRange(c, r)}\nAuthorised: ${[r[P.item], r[P.qty]].filter(Boolean).join(" — ")}\n\nYour permit (keep this link — show it on site; anyone checking can scan its QR code): ${digitalUrl(r)}\n\nPlease keep to the conditions on the permit.`;
    case "suspended": case "revoked": return `Hello ${first}, your ${type} permit ${r[P.no]} has been ${kind} by ${cpa}.${why}\n\nPlease stop all work under this permit and contact the CPA office.`;
    default: return `Hello ${first}, an update on your ${type} application ${ref} from ${cpa}: ${shownStage(r)}. Track it here: ${track}`;
  }
}
const KIND_TITLE = { received: "Acknowledge the application", info: "Ask the applicant for more information", approved: "Tell the applicant it was approved",
  payment: "Send the approval and payment details", rejected: "Tell the applicant the decision", issued: "Send the permit to the holder", suspended: "Tell the holder", revoked: "Tell the holder" };

async function notifyApplicant(c, r, kind, after) {
  const settings = await ensureSettings(c), wa = await waStatus(c);
  if (kind === "issued") await ensureMeta(c, r);
  const e = c.esc, phone = c.waNumber(r[P.phone]), text = messageFor(c, r, kind, settings);
  const { scrim, close } = c.govModal(KIND_TITLE[kind] || "Message the applicant", `
    <p class="hint" style="margin:0 0 8px;">To <b>${e(holderOf(r))}</b>${r[P.phone] ? ` · ${e(r[P.phone])}` : ""}${r[P.email] ? ` · ${e(r[P.email])}` : ""}. Edit the message if you like, then choose how to send it.</p>
    <textarea id="nt-msg" rows="9" style="width:100%;">${e(text)}</textarea>
    ${kind === "issued" && digitalUrl(r) ? `<div class="hint" style="margin-top:6px;">Digital permit: <a href="${e(digitalUrl(r))}" target="_blank" rel="noopener">open it</a> — the holder can show it on their phone; its QR code checks validity on site.</div>` : ""}
    ${r[P.memberRef] ? `<p class="hint" style="margin:6px 0 0;">Member ${e(r[P.memberRef])}: if they turned on member-portal notifications, their phone was told automatically.</p>` : ""}
    <div id="nt-out" class="hint" style="margin-top:8px;"></div>`,
    `<button class="btn" data-act="close" type="button">Not now</button>
     ${phone && wa.connected ? `<button class="btn primary" type="button" id="nt-api">Send by WhatsApp Business</button>` : ""}
     ${phone ? `<button class="btn${wa.connected ? "" : " primary"}" type="button" id="nt-wa" style="${wa.connected ? "" : "background:#25d366;border-color:#25d366;color:#06361a;"}">Open WhatsApp chat</button>` : ""}
     ${kind === "issued" && r[P.email] ? `<button class="btn" type="button" id="nt-mail">E-mail the permit</button>` : ""}
     <button class="btn" type="button" id="nt-copy">Copy</button>`, 640);
  const $ = (s) => scrim.querySelector(s), out = $("#nt-out"), msg = () => $("#nt-msg").value.trim();
  const finish = async (via) => {
    if (r._id) await c.repo.addPermitEvent(c.orgId, r._id, { kind: "message", title: `${KIND_TITLE[kind] || "Message"} — ${via}`, detail: msg() }).catch(() => {});
    if (kind === "issued" && r._id) { try { r._sentAt = await c.repo.markPermitSent(r._id, via); r._sentVia = via; } catch (err) {} }
    close(); if (after) after();
  };
  const api = $("#nt-api");
  if (api) api.onclick = async () => {
    api.disabled = true; out.textContent = "Sending…";
    try {
      const res = await c.repo.whatsappSend({ org_id: c.orgId, mode: "template", body: msg(), recipients: [{ name: r[P.appName] || "", phone }] });
      if (res.sent) { c.toast("Sent by WhatsApp."); finish("WhatsApp Business"); }
      else { api.disabled = false; out.textContent = "Not sent: " + (((res.results || [])[0] || {}).error || "unknown error") + " — try the WhatsApp chat instead."; }
    } catch (err) { api.disabled = false; out.textContent = "Not sent: " + (err.message || err); }
  };
  const wab = $("#nt-wa");
  if (wab) wab.onclick = () => { window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg())}`, "_blank", "noopener"); finish("WhatsApp chat"); };
  const mail = $("#nt-mail");
  if (mail) mail.onclick = () => { mail.disabled = true; c.emailCertificate(r, certificateBody(c, r)).then(() => finish("e-mail")).catch(() => { mail.disabled = false; }); };
  $("#nt-copy").onclick = async () => { try { await navigator.clipboard.writeText(msg()); c.toast("Message copied."); } catch (err) { $("#nt-msg").select(); } };
}

/* ---- send every issued-but-not-yet-sent permit to its holder ---- */
async function sendAll(c, rows, rerender) {
  const wa = await waStatus(c), e = c.esc;
  await Promise.all(rows.map((r) => ensureMeta(c, r)));
  const withPhone = rows.filter((r) => c.waNumber(r[P.phone])), noPhone = rows.filter((r) => !c.waNumber(r[P.phone]));
  let i = 0, sent = 0;
  const { scrim, close } = c.govModal(`Send ${rows.length} permit${rows.length > 1 ? "s" : ""} to their holders`, `<div id="sa"></div>`, `<button class="btn" data-act="close" type="button">Done</button>`, 620);
  const box = scrim.querySelector("#sa");
  const mark = async (r, via, text) => {
    try { r._sentAt = await c.repo.markPermitSent(r._id, via); r._sentVia = via; } catch (err) {}
    c.repo.addPermitEvent(c.orgId, r._id, { kind: "message", title: `Permit sent to holder — ${via}`, detail: text }).catch(() => {});
    sent++;
  };
  const tail = () => `${noPhone.length ? `<p class="hint" style="margin-top:10px;"><b>${noPhone.length} without a cell number:</b> ${noPhone.map((r) => e(`${r[P.no]} ${holderOf(r)}`)).join(", ")} — print their certificates or e-mail them from the case file.</p>` : ""}`;
  if (!withPhone.length) { box.innerHTML = `<p>None of these holders has a cell number on file.</p>${tail()}`; return; }
  if (wa.connected) {
    box.innerHTML = `<p style="margin:0 0 8px;">Each holder gets their own message with a link to their digital permit, from your WhatsApp Business number.</p>
      <ul class="hint" style="margin:0 0 8px;padding-left:18px;">${withPhone.map((r) => `<li>${e(r[P.no])} — ${e(holderOf(r))} (${e(r[P.phone])})</li>`).join("")}</ul>
      <button type="button" class="btn primary" id="sa-go">Send ${withPhone.length} by WhatsApp Business</button><div id="sa-prog" class="hint" style="margin-top:8px;"></div>${tail()}`;
    box.querySelector("#sa-go").onclick = async (ev) => {
      ev.target.disabled = true; const prog = box.querySelector("#sa-prog"); const errs = [];
      for (const r of withPhone) {
        const text = messageFor(c, r, "issued", SETTINGS);
        try {
          const res = await c.repo.whatsappSend({ org_id: c.orgId, mode: "template", body: text, recipients: [{ name: r[P.appName] || "", phone: c.waNumber(r[P.phone]) }] });
          if (res.sent) await mark(r, "WhatsApp Business", text); else errs.push(`${r[P.no]}: ${((res.results || [])[0] || {}).error || "not sent"}`);
        } catch (err) { errs.push(`${r[P.no]}: ${err.message || err}`); }
        if (scrim.isConnected) prog.textContent = `${sent} sent${errs.length ? `, ${errs.length} not sent` : ""}…`;
      }
      if (scrim.isConnected) prog.innerHTML = `<b>Done.</b> ${sent} sent.${errs.length ? `<div>${errs.map(e).join("<br>")}</div>` : ""}`;
      rerender();
    };
    return;
  }
  const paint = () => {
    if (i >= withPhone.length) { box.innerHTML = `<p><b>That was the last one.</b> ${sent} of ${withPhone.length} chats opened.</p>${tail()}`; rerender(); return; }
    const r = withPhone[i], text = messageFor(c, r, "issued", SETTINGS);
    box.innerHTML = `<div class="hint">${i + 1} of ${withPhone.length} · ${sent} sent</div><h4 style="margin:6px 0 2px;">${e(r[P.no])} — ${e(holderOf(r))}</h4>
      <div class="hint mono" style="margin-bottom:6px;">${e(r[P.phone])}</div><textarea id="sa-msg" rows="8" style="width:100%;">${e(text)}</textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;"><button type="button" class="btn primary" id="sa-open" style="background:#25d366;border-color:#25d366;color:#06361a;">Open WhatsApp &amp; next</button><button type="button" class="btn" id="sa-skip">Skip</button></div>${tail()}`;
    box.querySelector("#sa-open").onclick = async () => {
      const t = box.querySelector("#sa-msg").value.trim();
      window.open(`https://wa.me/${c.waNumber(r[P.phone])}?text=${encodeURIComponent(t)}`, "_blank", "noopener");
      await mark(r, "WhatsApp chat", t); i++; paint();
    };
    box.querySelector("#sa-skip").onclick = () => { i++; paint(); };
  };
  paint();
}

/* ---- entry points for the Timber Map (timber-map.js via dashboard.js) ---- */
export async function openPermitById(c, id, rerender) {
  let r = (c.DATA.assets.permits || []).find((x) => x._id === id);
  if (!r) { try { await c.repo.mergeNewPermits(c.orgId, c.DATA); } catch (e) {} r = (c.DATA.assets.permits || []).find((x) => x._id === id); }
  await ensureTypes(c);
  if (r) openCase(c, r, rerender); else c.toast("That permit isn't in the register yet — reload the page.", true);
}
export function newCompartmentApplication(c, rerender, comp) {
  const p = blankRow();
  Object.assign(p, { [P.type]: "Timber harvesting", [P.site]: comp.name, [P.location]: [comp.portion, comp.name].filter(Boolean).join(" — "), [P.item]: comp.species || "" });
  p._comp = comp.id; p.__title = `New timber permit — ${comp.name}`;
  return newApplication(c, rerender, p);
}
async function pickCompartment(c, r, after) {
  let list = [];
  try { list = await c.repo.listCompartments(c.orgId); } catch (e) { c.toast("Couldn't load the compartments.", true); return; }
  if (!list.length) { c.toast("No land compartments yet — add them on Land & Assets → Timber Map.", true); return; }
  const label = (x) => `${x.name}${x.portion ? " (" + x.portion + ")" : ""}`;
  const cur = list.find((x) => x.id === r._comp);
  c.openModal("Link to a land compartment", [
    { key: "info", label: "", type: "info", value: "The compartment this permit covers. It shows on the Timber Map and in its permit list." },
    { key: "comp", label: "Compartment", type: "select", options: ["— none —", ...list.map(label)], value: cur ? label(cur) : "— none —" },
  ], (o) => {
    const pick = list.find((x) => label(x) === o.comp) || null;
    c.repo.setPermitCompartment(r._id, pick ? pick.id : null).then(() => {
      r._comp = pick ? pick.id : "";
      if (pick && !r[P.site]) { r[P.site] = pick.name; c.commit("permits"); }
      c.repo.addPermitEvent(c.orgId, r._id, { kind: "note", title: pick ? `Linked to compartment ${pick.name}` : "Compartment link removed" }).catch(() => {});
      after();
    }).catch((err) => c.toast("Couldn't save: " + (err.message || err), true));
  }, "Save");
}
