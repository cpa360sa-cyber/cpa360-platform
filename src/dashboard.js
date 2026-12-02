/* ============================================================================
   dashboard.js — the nine-view CPA360 dashboard, ported from the Command Center
   to run inside the platform shell, backed by Supabase (see repo.js).

   Changed from the standalone version:
     · DATA is loaded from / saved to Postgres, one section per edit
     · commit(section) writes just that section, then re-renders
     · realtime (postgres_changes) re-hydrates on other members' edits
     · CAN_EDIT (role !== 'viewer') hides every edit control
     · the sidebar, theme toggle, hash router and demo/JSON tools are the shell's
   Everything else — renderers, charts, editors, modals, print — is unchanged.
   ============================================================================ */
import * as repo from "./repo.js";
import { qrSvg } from "./qr.js";
import { renderCommunication, openDeathNotice } from "./communication.js";
import { processSignatureImage } from "./orgs.js";
import { openFamilyTree } from "./family-tree.js";
import { findRegisterMatch, last4, memberRef, levelOfRole, refForPosition } from "./family-tree-logic.js";
import { verificationStats, verificationReportHtml, verificationCsv } from "./verification-report.js";
import { makeApplicationFormPdf } from "./application-form-pdf.js";
import { renderTenderCentre } from "./tender-centre.js";
import { openHouseholdImport } from "./household-import.js";
import { openIdIntake } from "./id-intake.js";
import { renderFamilyTrees } from "./family-trees.js";
import { renderIntake } from "./intake.js";
import { openBirthdayPoster } from "./birthday-poster-ui.js";
import { openReminderDialog } from "./birthday-reminder-ui.js";
import { posterDoneToday, markPosterDone } from "./birthday-reminder.js";
import { initDashLayout } from "./dash-layout.js";

/* ============ constants ============ */
const ICONS = {
  good: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M4 12.5l5 5L20 6"/></svg>',
  warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3.5 22 20H2z"/><path d="M12 10v4.2M12 17.2v.1"/></svg>',
  critical: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
  neutral: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="9"/><path d="M9 12h6"/></svg>',
};
const PENCIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L20 8l-4-4L4 16z"/></svg>';
const TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
const CLIP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 8.5 12.5 17a4 4 0 0 1-5.7-5.7l8-8a2.7 2.7 0 0 1 3.8 3.8l-8 8a1.4 1.4 0 0 1-2-2l7.3-7.3"/></svg>';
const ATTENDEES = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3"/><path d="M2 20c0-3.3 3.1-6 7-6s7 2.7 7 6"/><circle cx="17.5" cy="9" r="2.3"/><path d="M15.6 13c2.7.5 4.9 2.5 4.9 6"/></svg>';
const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M8 5v14l11-7z"/></svg>';
const AUDIO_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></svg>';
const FILE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M7 3h7l5 5v13H7z"/><path d="M13 3v6h6"/></svg>';

const STATUS_TONE = {
  "Completed": "good", "Verified": "good", "Active": "good", "On Track": "good", "Complete": "good", "Valid": "good", "Paid": "good",
  "Implemented": "good", "Adopted": "good", "Closed": "good", "Quorate": "good", "Managed": "good", "Recused": "good", "Done": "good",
  "Adopted": "good", "Actioned": "good", "Filled": "good", "Approved": "good",
  "In Progress": "warning", "Pending": "warning", "Pending Verification": "warning", "Expiring Soon": "warning", "At Risk": "warning", "Under Renewal": "warning",
  "Open": "warning", "Draft": "warning", "Forming": "warning", "Upcoming": "warning", "Declared": "warning", "Scheduled": "warning",
  "Under Review": "warning", "On leave": "warning", "Archived": "warning", "Frozen": "warning",
  "Received": "warning", "Awaiting Documents": "warning", "Recommended": "warning", "Added to Register": "good", "Rejected": "critical",
  "Awarded": "good", "Unsuccessful": "neutral", "Evaluated": "neutral", "Non-responsive": "critical", "Eliminated (functionality)": "critical", "Withdrawn": "neutral",
  "Overdue": "critical", "Disputed": "critical", "Delayed": "critical", "Vacant": "critical", "Inquorate": "critical", "Outstanding": "critical", "Expired": "critical",
  "Not Started": "neutral", "Retired": "neutral", "Exited": "neutral", "Disposed": "neutral",
  "In use": "good", "In storage": "neutral", "Under repair": "warning", "Lost / stolen": "critical", "Disposed / written off": "neutral",
};
const MATURITY = [
  { name: "Critical", min: 0, max: 30 }, { name: "Foundational", min: 31, max: 50 },
  { name: "Developing", min: 51, max: 70 }, { name: "Consolidating", min: 71, max: 85 },
  { name: "Mature", min: 86, max: 100 },
];
const ACTION_CATEGORIES = ["Governance", "Administration", "Finance", "HR", "Beneficiary", "Land & Assets", "Projects", "Productivity", "Commercialisation"];
const ACTION_STATUSES = ["Not Started", "In Progress", "Overdue", "Completed"];
const PROJECT_STAGES = ["Concept", "Business Case", "Approved", "Implementation", "Complete"];
const PROJECT_STATUSES = ["Not Started", "On Track", "At Risk", "Delayed", "Complete"];

export const NAV = [
  { id: "exec", label: "Executive Dashboard", group: "Overview", eyebrow: "Overview", title: "CPA Executive Dashboard", sub: "Institutional score, journey stage and the alerts that need the Committee's attention." },
  { id: "score", label: "Institutional Performance", group: "Performance", eyebrow: "Performance", title: "Institutional Performance", sub: "The CPA360™ 100-point institutional score across nine weighted domains." },
  { id: "journey", label: "CPA360 Journey", group: "Performance", eyebrow: "Performance", title: "The CPA360™ Journey", sub: "Seven stages from Assess to Scale — where this CPA is, and what comes next." },
  { id: "profile", label: "Governance Centre", group: "Operations", eyebrow: "Operations", title: "Governance Centre", sub: "Institutional identity, EXCO and office bearers, committees, resolutions, meetings and the governance calendar." },
  { id: "beneficiary", label: "Beneficiary Centre", group: "Operations", eyebrow: "Operations", title: "Beneficiary Centre", sub: "The Master Beneficiary Register — verification, households, succession, deceased members and disputes." },
  { id: "communication", label: "Communication", group: "Operations", eyebrow: "Operations", title: "Communication Centre", sub: "Announcements, notices and member replies — WhatsApp Business, one-by-one WhatsApp and printed notices in one place." },
  { id: "administration", label: "Administration", group: "Operations", eyebrow: "Operations", title: "Administration Centre", sub: "Correspondence, the delegation-of-authority matrix, policies & SOPs and the institutional records index." },
  { id: "hr", label: "HR", group: "Operations", eyebrow: "Operations", title: "HR Centre", sub: "Staff register, positions and the organogram, and monthly payroll summaries." },
  { id: "finance", label: "Finance & Procurement", group: "Operations", eyebrow: "Operations", title: "Finance & Procurement", sub: "Budget, transactions, requisitions, purchase orders, suppliers, payments and procurement compliance." },
  { id: "tenders", label: "Tender Centre", group: "Operations", eyebrow: "Operations", title: "Tender Centre", sub: "Tenders and quotations from need to contract — tender numbers, committees, SBD documents, PPPFA scoring, awards and objections." },
  { id: "assets", label: "Land & Assets", group: "Operations", eyebrow: "Operations", title: "Land & Assets", sub: "Land parcels, allocations, leases, permits, infrastructure, the asset register and maintenance." },
  { id: "productivity", label: "Productivity Centre", group: "Operations", eyebrow: "Operations", title: "Productivity Centre", sub: "Crops, orchards, timber, livestock, water, labour, inputs, harvest, sales and cost of production." },
  { id: "projects", label: "Projects & Commercialisation", group: "Operations", eyebrow: "Operations", title: "Projects & Commercialisation", sub: "Project pipeline and scorecards, business cases, funding readiness, markets, partnerships and revenue." },
  { id: "masterfile", label: "CPA Master File", group: "Records", eyebrow: "Records", title: "CPA Master File", sub: "The complete institutional record, indexed to the CPA360™ Master File structure." },
  { id: "gallery", label: "Gallery / Media", group: "Records", eyebrow: "Records", title: "Gallery & Media", sub: "Photos, videos and audio — meeting evidence, site visits, verification photos — organized automatically by date." },
  { id: "actions", label: "Action Tracker", group: "Tools", eyebrow: "Tools", title: "Action Tracker", sub: "Open items from resolutions, assessments and Committee decisions, in one place." },
  { id: "impact", label: "Impact & M&E", group: "Tools", eyebrow: "Tools", title: "Impact & M&E", sub: "The outcomes CPA360™ implementation is producing on the ground." },
];

/* The CPA360 journey — 7 stages. `n` matches gates.n from the DB. */
const JOURNEY = [
  { n: 1, key: "Assess",          blurb: "Baseline the institution: assessment, master-file audit, beneficiary and land position established." },
  { n: 2, key: "Recover",         blurb: "Restore legal standing and control — constitution, EXCO, banking, and the most urgent compliance gaps closed." },
  { n: 3, key: "Stabilise",       blurb: "Core systems run consistently: minuted meetings, bookkeeping, records management, a working action tracker." },
  { n: 4, key: "Professionalise", blurb: "Institutionalise the systems — delegation of authority, budgeting, audited finances, full registers." },
  { n: 5, key: "Productivise",    blurb: "Put the land to work: enterprises identified, production planned and recorded, cost of production tracked." },
  { n: 6, key: "Commercialise",   blurb: "Turn production into income — market linkages, off-take agreements, partnerships, diversified revenue." },
  { n: 7, key: "Scale",           blurb: "Investment-ready: a bankable business plan, investment-grade governance and finance, a funding pipeline." },
];

/* ============ module state ============ */
let DATA = null;
let orgId = null;
let CAN_EDIT = false;
/* Access levels: a Member edits the day-to-day records but Finance & Procurement and HR are for Admins and
   Owners (the database enforces the same rule). CAN_EDIT is worked out per view from these. */
let BASE_EDIT = false;
const MEMBER_LOCKED_VIEWS = { finance: "Finance & Procurement", hr: "HR", tenders: "Tender Centre" };
const viewLocked = (v) => ROLE === "member" && !!MEMBER_LOCKED_VIEWS[v];
const syncEditFlag = (v) => { CAN_EDIT = BASE_EDIT && !viewLocked(v); };
let ROLE = "viewer";
let container = null;
let currentView = "profile";
let onChange = null;
let channel = null;
let pendingRemote = false;
let suppressRemoteUntil = 0;   // ignore the echo of our own writes for a moment
const rendered = new Set();
let actionsFilter = "All";

/* ============ helpers ============ */
const esc = (s) => (s == null ? "" : String(s)).replace(/[&<>"']/g, (m) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const fmtR = (n) => "R " + Math.round(+n || 0).toLocaleString("en-ZA");
const fmtPct = (n) => (Math.round(n * 10) / 10) + "%";
const EMPTY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M9 13h6"/></svg>';
const emptyRow = (cols, msg) => `<tr><td colspan="${cols}"><div class="state">${EMPTY_SVG}<p>${esc(msg)}</p></div></td></tr>`;
const stateHtml = (kind, msg, action) =>
  `<div class="state">${kind === "loading" ? '<span class="spinner"></span>' : kind === "error"
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>' : EMPTY_SVG}
    <p>${esc(msg)}</p>${action || ""}</div>`;
const maturityBand = (score) => MATURITY.find((b) => score >= b.min && score <= b.max) || MATURITY[0];
const scoreTotal = () => DATA.score.domains.reduce((s, d) => s + domainScore(d), 0);
function pill(label, tone) { return `<span class="pill ${tone}">${ICONS[tone]}${label}</span>`; }
function statusPill(label) { return pill(esc(label), STATUS_TONE[label] || "neutral"); }

let toastTimer = null;
export function toast(msg, isErr) {
  document.querySelectorAll(".cpa-dash-toast").forEach((e) => e.remove());
  const t = document.createElement("div");
  t.className = "cpa-dash-toast" + (isErr ? " err" : "");
  t.textContent = msg;
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 4200);
}

/* ============ chart helpers ============ */
function barRows(items, { fmtVal, cls } = {}) {
  const max = Math.max(1, ...items.map((i) => i.max ?? i.value));
  return items.map((it) => {
    const pct = Math.max(2, Math.min(100, (it.value / (it.max ?? max)) * 100));
    const barCls = it.cls || cls || "";
    const valStr = fmtVal ? fmtVal(it) : it.value;
    return `<div class="bar-row"><div class="lbl">${esc(it.label)}</div>
      <div class="bar-track"><div class="bar-fill ${barCls}" style="width:${pct}%"></div></div>
      <div class="val">${valStr}</div></div>`;
  }).join("");
}
function scoreGauge(value, max, size = 168) {
  const r = size / 2 - 14, c = size / 2, circ = 2 * Math.PI * r;
  const dash = circ * Math.max(0, Math.min(1, value / max));
  const gid = "sg" + Math.round(size) + "_" + value;
  const num = size >= 150 ? 34 : Math.round(size * 0.22);
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Score ${value} out of ${max}">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="var(--brand)"/><stop offset="1" stop-color="var(--brand-2)"/></linearGradient></defs>
    <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--surface-3)" stroke-width="13"/>
    <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="url(#${gid})" stroke-width="13"
      stroke-linecap="round" stroke-dasharray="${dash} ${circ}" transform="rotate(-90 ${c} ${c})"/>
    <text x="${c}" y="${c - 2}" text-anchor="middle" font-family="Libre Franklin, sans-serif" font-weight="800" font-size="${num}" fill="var(--ink)">${value}</text>
    <text x="${c}" y="${c + 16}" text-anchor="middle" font-family="Public Sans, sans-serif" font-size="11" fill="var(--ink-muted)">of ${max} points</text></svg>`;
}
function donut(slices, size = 160) {
  const total = slices.reduce((s, x) => s + x.value, 0) || 1;
  const r = size / 2 - 10, c = size / 2, circ = 2 * Math.PI * r;
  let offset = 0;
  const circles = slices.map((sl) => {
    const dash = (sl.value / total) * circ;
    const el = `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${sl.color}" stroke-width="18"
      stroke-dasharray="${dash} ${circ}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${c} ${c})"/>`;
    offset += dash;
    return el;
  }).join("");
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${total.toLocaleString()} members">
    <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--surface-3)" stroke-width="18"/>${circles}
    <text x="${c}" y="${c - 2}" text-anchor="middle" font-family="Libre Franklin, sans-serif" font-weight="800" font-size="22" fill="var(--ink)">${total.toLocaleString()}</text>
    <text x="${c}" y="${c + 16}" text-anchor="middle" font-family="Public Sans, sans-serif" font-size="10.5" fill="var(--ink-muted)">members</text></svg>`;
}
function lineChart(containerId, months, values, { width = 560, height = 210 } = {}) {
  const el = container.querySelector("#" + containerId);
  if (!el) return;
  if (!values.length) { el.innerHTML = `<p class="muted">No cash history recorded.</p>`; return; }
  const pad = { l: 44, r: 14, t: 16, b: 26 };
  const w = width - pad.l - pad.r, h = height - pad.t - pad.b;
  const min = Math.min(...values) * 0.92, max = Math.max(...values) * 1.06 || 1;
  const x = (i) => pad.l + (i / Math.max(1, values.length - 1)) * w;
  const y = (v) => pad.t + h - ((v - min) / ((max - min) || 1)) * h;
  const pts = values.map((v, i) => [x(i), y(v)]);
  const path = pts.map((p, i) => (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
  const area = path + ` L${pts[pts.length - 1][0].toFixed(1)},${pad.t + h} L${pts[0][0].toFixed(1)},${pad.t + h} Z`;
  let grid = "";
  for (let i = 0; i <= 4; i++) {
    const gy = pad.t + (h / 4) * i, gv = max - ((max - min) / 4) * i;
    grid += `<line x1="${pad.l}" y1="${gy}" x2="${width - pad.r}" y2="${gy}" stroke="var(--grid-line)" stroke-width="1"/>
      <text x="${pad.l - 8}" y="${gy + 3}" text-anchor="end" font-size="9.5" fill="var(--ink-muted)" font-family="IBM Plex Mono, monospace">R${Math.round(gv / 1000)}k</text>`;
  }
  const xLabels = months.map((m, i) => i % 2 === 0 ? `<text x="${x(i)}" y="${height - 6}" text-anchor="middle" font-size="9.5" fill="var(--ink-muted)">${esc(m)}</text>` : "").join("");
  const lastIdx = values.length - 1;
  const dots = pts.map((p, i) => i === lastIdx
    ? `<circle cx="${p[0]}" cy="${p[1]}" r="4.5" fill="var(--brand)" stroke="var(--surface)" stroke-width="2"/>`
    : `<circle class="hp" data-i="${i}" cx="${p[0]}" cy="${p[1]}" r="10" fill="transparent"/>`).join("");
  el.innerHTML = `<svg width="100%" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet">
    <defs><linearGradient id="lg-${containerId}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="var(--series-1)" stop-opacity="0.30"/><stop offset="100%" stop-color="var(--series-1)" stop-opacity="0.02"/>
    </linearGradient></defs>${grid}
    <path d="${area}" fill="url(#lg-${containerId})" stroke="none"/>
    <path d="${path}" fill="none" stroke="var(--series-1)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}${xLabels}
    <line id="crosshair-${containerId}" x1="0" y1="${pad.t}" x2="0" y2="${pad.t + h}" stroke="var(--ink-muted)" stroke-width="1" stroke-dasharray="3 3" opacity="0"/>
  </svg><div class="chart-tip" id="tip-${containerId}"></div>`;
  const tip = el.querySelector("#tip-" + containerId);
  const crosshair = el.querySelector("#crosshair-" + containerId);
  el.querySelectorAll(".hp").forEach((hp) => {
    const show = () => {
      const i = +hp.dataset.i;
      const rect = el.getBoundingClientRect();
      const scale = rect.width / width;
      tip.style.opacity = 1;
      tip.style.left = (pts[i][0] * scale + 8) + "px";
      tip.style.top = (pts[i][1] * scale - 30) + "px";
      tip.textContent = `${months[i]} — ${fmtR(values[i])}`;
      crosshair.setAttribute("x1", pts[i][0]); crosshair.setAttribute("x2", pts[i][0]);
      crosshair.setAttribute("opacity", 1);
    };
    const hide = () => { tip.style.opacity = 0; crosshair.setAttribute("opacity", 0); };
    hp.addEventListener("mousemove", show);
    hp.addEventListener("mouseleave", hide);
    hp.addEventListener("touchstart", show, { passive: true });
    hp.addEventListener("touchend", hide);
  });
}

/* ============ modal system ============ */
function fieldHtml(f) {
  const v = esc(f.value);
  if (f.type === "info")
    return `<div class="field"><label>${esc(f.label)}</label><div class="hint" style="padding:8px 0 2px;">${v}</div></div>`;
  if (f.type === "select")
    return `<div class="field"><label for="fld-${f.key}">${esc(f.label)}</label>
      <select id="fld-${f.key}" name="${f.key}">${f.options.map((o) =>
        `<option${String(o) === String(f.value) ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></div>`;
  if (f.type === "textarea")
    return `<div class="field"><label for="fld-${f.key}">${esc(f.label)}</label>
      <textarea id="fld-${f.key}" name="${f.key}" rows="3">${v}</textarea></div>`;
  if (f.type === "checks") {   // tick-list: value is an array of the ticked options
    const on = new Set(Array.isArray(f.value) ? f.value : []);
    return `<fieldset class="field" style="border:0;padding:0;margin:0;min-width:0;"><legend style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.4px;color:var(--ink-muted);margin-bottom:6px;">${esc(f.label)}</legend>
      ${f.options.map((o) => `<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;text-transform:none;letter-spacing:0;font-weight:400;color:var(--ink);padding:3px 0;cursor:pointer;">
        <input type="checkbox" name="${f.key}" value="${esc(o)}"${on.has(o) ? " checked" : ""} style="width:auto;margin-top:2px;"> <span>${esc(o)}</span></label>`).join("")}</fieldset>`;
  }
  return `<div class="field"><label for="fld-${f.key}">${esc(f.label)}</label>
    <input id="fld-${f.key}" name="${f.key}" type="${f.type || "text"}" value="${v}"${f.type === "number" ? ' inputmode="numeric"' : ""}></div>`;
}
function openModal(title, fields, onSave, saveLabel) {
  const scrim = document.createElement("div");
  scrim.className = "modal-scrim cpa-dash";
  scrim.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <h3>${esc(title)}</h3>
    <div class="modal-body">${fields.map(fieldHtml).join("")}</div>
    <div class="modal-foot">
      <button class="btn" data-act="cancel" type="button">Cancel</button>
      <button class="btn primary" data-act="save" type="button">${esc(saveLabel || "Save")}</button>
    </div></div>`;
  document.body.appendChild(scrim);
  const close = () => { scrim.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); });
  scrim.querySelector('[data-act="cancel"]').onclick = close;
  scrim.querySelector('[data-act="save"]').onclick = () => {
    const out = {};
    let bad = false;
    fields.forEach((f) => {
      if (f.type === "info") return;
      if (f.type === "checks") { out[f.key] = [...scrim.querySelectorAll(`[name="${f.key}"]:checked`)].map((i) => i.value); return; }
      const inp = scrim.querySelector(`[name="${f.key}"]`);
      out[f.key] = inp.value.trim();
      if (f.required && !out[f.key]) { inp.style.borderColor = "var(--status-critical)"; bad = true; }
      else inp.style.borderColor = "";
    });
    if (bad) return;
    if (onSave(out) !== false) close();
  };
  const first = scrim.querySelector("input,select,textarea");
  if (first) first.focus();
}
function confirmModal(msg, onYes) {
  const scrim = document.createElement("div");
  scrim.className = "modal-scrim cpa-dash";
  scrim.innerHTML = `<div class="modal" role="dialog" aria-modal="true" style="width:min(400px,100%)">
    <h3>Please confirm</h3>
    <div class="modal-body"><p style="margin:0;">${esc(msg)}</p></div>
    <div class="modal-foot">
      <button class="btn" data-act="no" type="button">Cancel</button>
      <button class="btn danger" data-act="yes" type="button">Confirm</button>
    </div></div>`;
  document.body.appendChild(scrim);
  const close = () => scrim.remove();
  scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); });
  scrim.querySelector('[data-act="no"]').onclick = close;
  scrim.querySelector('[data-act="yes"]').onclick = () => { close(); onYes(); };
  scrim.querySelector('[data-act="yes"]').focus();
}

/* ============ document attachments ============ */
const fmtBytes = (n) => n == null ? "" : n < 1024 ? n + " B"
  : n < 1048576 ? (n / 1024).toFixed(0) + " KB" : (n / 1048576).toFixed(1) + " MB";

function docCount(section, refId) {
  const m = (DATA && DATA._docCounts && DATA._docCounts[section]) || {};
  return m[refId == null ? "_" : String(refId)] || 0;
}

/* Reusable file manager. section: 'masterfile'|'action'|'score'|'general'|....
   opts.accept: input "accept" attribute (e.g. "application/pdf,.pdf") to steer the file
   picker; opts.match: a RegExp tested against the chosen file's name/type before upload
   (client-side only — the storage bucket itself accepts any file type). Both optional. */
function attachmentsModal(section, refId, title, opts) {
  opts = opts || {};
  const scrim = document.createElement("div");
  scrim.className = "modal-scrim cpa-dash";
  scrim.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <h3>${esc(title)}</h3>
    <div class="modal-body" style="display:block;">
      <div id="att-list">${stateHtml("loading", "Loading…")}</div>
      ${CAN_EDIT ? `<label class="btn primary" style="margin-top:12px;display:inline-flex;cursor:pointer;">
        ${esc(opts.label || "Upload a file")}<input type="file" id="att-file" hidden${opts.accept ? ` accept="${esc(opts.accept)}"` : ""}></label>
        <span id="att-msg" style="font-size:11.5px;color:var(--ink-muted);margin-left:8px;"></span>` : ""}
    </div>
    <div class="modal-foot"><button class="btn primary" data-act="close" type="button">Done</button></div>
  </div>`;
  document.body.appendChild(scrim);
  const listEl = scrim.querySelector("#att-list");
  const msg = scrim.querySelector("#att-msg");
  const close = () => scrim.remove();
  scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); });
  scrim.querySelector('[data-act="close"]').onclick = close;

  async function refresh() {
    try {
      const docs = await repo.listDocs(orgId, section, refId);
      listEl.innerHTML = docs.length ? docs.map((d) => `
        <div class="le-row">
          <span title="${esc(d.name)}">${esc(d.name)} <span style="color:var(--ink-muted);">${fmtBytes(d.size)}</span></span>
          <span class="row-actions">
            <button type="button" data-dl="${d.id}" title="Download" aria-label="Download">${CLIP}</button>
            ${CAN_EDIT ? `<button type="button" data-rm="${d.id}" title="Delete" aria-label="Delete">${TRASH}</button>` : ""}
          </span>
        </div>`).join("") : stateHtml("empty", "No files yet.");
      listEl.querySelectorAll("[data-dl]").forEach((b) => (b.onclick = async () => {
        const d = docs.find((x) => x.id === b.dataset.dl);
        try { window.open(await repo.docUrl(d.path), "_blank", "noopener"); }
        catch (e) { toast("Couldn't open file", true); }
      }));
      listEl.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => {
        const d = docs.find((x) => x.id === b.dataset.rm);
        confirmModal(`Delete "${d.name}"?`, async () => {
          try { await repo.deleteDoc(d); bumpDocCount(section, refId, -1); refresh(); renderCurrent(); if (onChange) onChange(); }
          catch (e) { toast("Couldn't delete: " + (e.message || e), true); }
        });
      }));
    } catch (e) {
      listEl.innerHTML = stateHtml("error", "Couldn't load files. " + (e.message || e));
    }
  }
  refresh();

  const fileInput = scrim.querySelector("#att-file");
  if (fileInput) fileInput.onchange = async () => {
    const f = fileInput.files[0];
    if (!f) return;
    if (opts.match && !opts.match.test(f.name) && !opts.match.test(f.type)) {
      msg.textContent = opts.matchMsg || "Unsupported file type."; fileInput.value = ""; return;
    }
    if (f.size > 25 * 1048576) { msg.textContent = "Max 25 MB."; fileInput.value = ""; return; }
    msg.textContent = "Uploading…";
    try {
      await repo.uploadDoc(orgId, section, refId, f);
      bumpDocCount(section, refId, 1);
      msg.textContent = "";
      fileInput.value = "";
      refresh();
      renderCurrent();
      if (onChange) onChange();
    } catch (e) {
      msg.textContent = "Failed: " + (e.message || e);
    }
  };
}

/* Inline file manager for a section/ref — used as a sub-tab panel. */
function mountFileList(host, section, refId, title, hint) {
  host.innerHTML = `
    <div class="card">
      <div class="card-head"><div><h3>${esc(title)}</h3>${hint ? `<span class="hint">${esc(hint)}</span>` : ""}</div>
        ${CAN_EDIT ? `<label class="btn primary" style="cursor:pointer;">Upload a file<input type="file" id="fl-file" hidden></label>` : ""}</div>
      <div id="fl-msg" style="font-size:11.5px;color:var(--ink-muted);margin-bottom:8px;"></div>
      <div id="fl-list">${stateHtml("loading", "Loading documents…")}</div>
    </div>`;
  const listEl = host.querySelector("#fl-list");
  const msg = host.querySelector("#fl-msg");
  async function refresh() {
    try {
      const docs = await repo.listDocs(orgId, section, refId);
      listEl.innerHTML = docs.length ? `<div class="table-wrap"><table><tbody>${docs.map((d) => `
        <tr><td style="font-weight:600;">${esc(d.name)}</td>
          <td class="mono" style="color:var(--ink-muted);">${fmtBytes(d.size)}</td>
          <td class="mono" style="color:var(--ink-muted);">${esc((d.uploaded_at || "").slice(0, 10))}</td>
          <td><span class="row-actions">
            <button type="button" data-dl="${d.id}" title="Download" aria-label="Download">${CLIP}</button>
            ${CAN_EDIT ? `<button type="button" data-rm="${d.id}" title="Delete" aria-label="Delete">${TRASH}</button>` : ""}
          </span></td></tr>`).join("")}</tbody></table></div>` : stateHtml("empty", "No documents here yet.");
      listEl.querySelectorAll("[data-dl]").forEach((b) => (b.onclick = async () => {
        const d = docs.find((x) => x.id === b.dataset.dl);
        try { window.open(await repo.docUrl(d.path), "_blank", "noopener"); } catch (e) { toast("Couldn't open file", true); }
      }));
      listEl.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => {
        const d = docs.find((x) => x.id === b.dataset.rm);
        confirmModal(`Delete "${d.name}"?`, async () => {
          try { await repo.deleteDoc(d); bumpDocCount(section, refId, -1); refresh(); if (onChange) onChange(); }
          catch (e) { toast("Couldn't delete", true); }
        });
      }));
    } catch (e) { listEl.innerHTML = stateHtml("error", "Couldn't load documents. " + (e.message || e)); }
  }
  refresh();
  const fi = host.querySelector("#fl-file");
  if (fi) fi.onchange = async () => {
    const f = fi.files[0];
    if (!f) return;
    if (f.size > 25 * 1048576) { msg.textContent = "Max 25 MB."; fi.value = ""; return; }
    msg.textContent = "Uploading…";
    try { await repo.uploadDoc(orgId, section, refId, f); bumpDocCount(section, refId, 1); msg.textContent = ""; fi.value = ""; refresh(); if (onChange) onChange(); }
    catch (e) { msg.textContent = "Failed: " + (e.message || e); }
  };
}

function bumpDocCount(section, refId, delta) {
  if (!DATA._docCounts) DATA._docCounts = {};
  (DATA._docCounts[section] ||= {});
  const k = refId == null ? "_" : String(refId);
  DATA._docCounts[section][k] = Math.max(0, (DATA._docCounts[section][k] || 0) + delta);
}

/* ============ spreadsheet (CSV) import ============ */
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", inQ = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

/* ============ spreadsheet (XLSX) import — no library: a minimal in-browser
   .xlsx reader. An .xlsx is a zip of XML parts; this walks the zip's central
   directory, inflates just the two parts needed (styles + the first
   worksheet's shared strings + cells) with the browser's built-in
   DecompressionStream, and returns the same row-array shape parseCSV() does
   so the rest of the import flow (column mapping, etc.) is untouched. */
function zipEntries(buf) {
  const dv = new DataView(buf), bytes = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a valid .xlsx file.");
  const total = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const entries = {};
  for (let n = 0; n < total; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const lhOff = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries[name] = { method, compSize, lhOff };
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { dv, bytes, entries };
}
async function zipReadText(z, name) {
  const e = z.entries[name];
  if (!e) return null;
  const nameLen = z.dv.getUint16(e.lhOff + 26, true);
  const extraLen = z.dv.getUint16(e.lhOff + 28, true);
  const start = e.lhOff + 30 + nameLen + extraLen;
  const raw = z.bytes.subarray(start, start + e.compSize);
  let out = raw;
  if (e.method !== 0) {
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    out = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return new TextDecoder("utf-8").decode(out);
}
const colToIndex = (ref) => {
  const m = /^([A-Z]+)/.exec(ref || "");
  if (!m) return 0;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};
function excelSerialToISODate(n) {
  const days = Math.floor(+n);
  const ms = Math.round((+n - days) * 86400000);
  return new Date(Date.UTC(1899, 11, 30) + days * 86400000 + ms).toISOString().slice(0, 10);
}
const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
async function xlsxDateStyles(z) {
  const xml = await zipReadText(z, "xl/styles.xml");
  if (!xml) return [];
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  const custom = {};
  doc.querySelectorAll("numFmts > numFmt").forEach((n) => { custom[n.getAttribute("numFmtId")] = n.getAttribute("formatCode") || ""; });
  const isDateFmt = (id) => {
    if (BUILTIN_DATE_FMTS.has(+id)) return true;
    const code = custom[id];
    return !!code && !/general/i.test(code) && /[ymdhs]/i.test(code.replace(/\[[^\]]*\]/g, ""));
  };
  return Array.from(doc.querySelectorAll("cellXfs > xf")).map((xf) => isDateFmt(xf.getAttribute("numFmtId") || "0"));
}
async function parseXLSX(buf) {
  if (typeof DecompressionStream === "undefined")
    throw new Error("This browser can't read Excel files — try Chrome, Edge or Safari 16.4+, or export as CSV.");
  const z = zipEntries(buf);
  const sstXml = await zipReadText(z, "xl/sharedStrings.xml");
  const sst = [];
  if (sstXml) {
    new DOMParser().parseFromString(sstXml, "application/xml").querySelectorAll("si").forEach((si) => {
      sst.push(Array.from(si.querySelectorAll("t")).map((t) => t.textContent).join(""));
    });
  }
  const dateStyles = await xlsxDateStyles(z);
  const sheetName = z.entries["xl/worksheets/sheet1.xml"]
    ? "xl/worksheets/sheet1.xml"
    : Object.keys(z.entries).find((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const sheetXml = sheetName && await zipReadText(z, sheetName);
  if (!sheetXml) throw new Error("No worksheet found in that file.");
  const doc = new DOMParser().parseFromString(sheetXml, "application/xml");
  const rows = [];
  doc.querySelectorAll("row").forEach((rowEl) => {
    const cells = [];
    rowEl.querySelectorAll("c").forEach((c) => {
      const idx = colToIndex(c.getAttribute("r"));
      const type = c.getAttribute("t");
      const styleIdx = c.getAttribute("s");
      let val = "";
      if (type === "inlineStr") {
        val = Array.from(c.querySelectorAll("is t")).map((t) => t.textContent).join("");
      } else {
        const vEl = c.querySelector("v");
        if (vEl) {
          if (type === "s") val = sst[+vEl.textContent] || "";
          else if (!type || type === "n") {
            val = vEl.textContent;
            if (styleIdx != null && dateStyles[+styleIdx] && val !== "") val = excelSerialToISODate(val);
          } else val = vEl.textContent;
        }
      }
      while (cells.length < idx) cells.push("");
      cells[idx] = val;
    });
    rows.push(cells);
  });
  return rows.filter((r) => r.some((v) => (v || "").trim() !== ""));
}

/* cfg: { title, targets:[{k,label,required}], make:(obj)=>row, arr:()=>array, section } */
function importModal(cfg) {
  const scrim = document.createElement("div");
  scrim.className = "modal-scrim cpa-dash";
  scrim.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Import ${esc(cfg.title)}">
    <h3>Import ${esc(cfg.title)} from a spreadsheet</h3>
    <div class="modal-body" style="display:block;">
      <p style="margin:0 0 10px;font-size:12px;color:var(--ink-2);">
        Upload a <strong>.csv</strong> or <strong>.xlsx</strong> spreadsheet. Match its columns to the fields below.</p>
      <label class="btn" style="cursor:pointer;display:inline-flex;">Choose file<input type="file" id="imp-file"
        accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>
      <span id="imp-name" style="font-size:11.5px;color:var(--ink-muted);margin-left:8px;"></span>
      <div id="imp-map" style="margin-top:14px;"></div>
      <label style="display:flex;gap:7px;align-items:center;margin-top:12px;font-size:12.5px;">
        <input type="checkbox" id="imp-replace"> Replace all existing rows (otherwise append)</label>
      <p id="imp-msg" style="margin:10px 0 0;font-size:12px;"></p>
    </div>
    <div class="modal-foot">
      <button class="btn" data-act="cancel" type="button">Cancel</button>
      <button class="btn primary" data-act="go" type="button" disabled>Import</button>
    </div>
  </div>`;
  document.body.appendChild(scrim);
  const close = () => scrim.remove();
  scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); });
  scrim.querySelector('[data-act="cancel"]').onclick = close;
  const mapEl = scrim.querySelector("#imp-map");
  const msg = scrim.querySelector("#imp-msg");
  const goBtn = scrim.querySelector('[data-act="go"]');
  let headers = [], dataRows = [];

  scrim.querySelector("#imp-file").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    scrim.querySelector("#imp-name").textContent = f.name;
    msg.textContent = "Reading…";
    let rows;
    try {
      rows = /\.xlsx$/i.test(f.name) ? await parseXLSX(await f.arrayBuffer()) : parseCSV(await f.text());
    } catch (err) {
      msg.textContent = "Couldn't read that file — " + (err.message || err);
      return;
    }
    if (rows.length < 2) { msg.textContent = "That file has no data rows."; return; }
    headers = rows[0].map((h) => h.trim());
    dataRows = rows.slice(1);
    const opts = ['<option value="">— skip —</option>']
      .concat(headers.map((h, i) => `<option value="${i}">${esc(h)}</option>`)).join("");
    mapEl.innerHTML = cfg.targets.map((t) => {
      const guess = headers.findIndex((h) => h.toLowerCase().replace(/[^a-z]/g, "").includes(
        t.label.toLowerCase().replace(/[^a-z]/g, "").slice(0, 5)));
      return `<div class="field" style="margin-bottom:8px;">
        <label>${esc(t.label)}${t.required ? " *" : ""}</label>
        <select data-t="${t.k}">${opts.replace(`value="${guess}"`, `value="${guess}" selected`)}</select>
      </div>`;
    }).join("");
    goBtn.disabled = false;
    msg.textContent = `${dataRows.length} row(s) ready.`;
  };

  goBtn.onclick = () => {
    const pick = {};
    mapEl.querySelectorAll("select[data-t]").forEach((s) => { pick[s.dataset.t] = s.value === "" ? null : +s.value; });
    const missing = cfg.targets.filter((t) => t.required && pick[t.k] == null);
    if (missing.length) { msg.textContent = "Map the required field(s): " + missing.map((m) => m.label).join(", "); return; }
    const built = dataRows.map((r, idx) => {
      const obj = {};
      cfg.targets.forEach((t) => { obj[t.k] = pick[t.k] == null ? "" : (r[pick[t.k]] || "").trim(); });
      return cfg.make(obj, idx);
    }).filter(Boolean);
    const arr = cfg.arr();
    if (scrim.querySelector("#imp-replace").checked) arr.length = 0;
    built.forEach((row) => arr.push(row));
    const extra = cfg.afterImport ? (cfg.afterImport(built) || "") : "";
    commit(cfg.section);
    toast(`Imported ${built.length} row(s) into ${cfg.title}.${extra}`);
    close();
  };
}

/* ============ generic editors ============ */
function objectEditor(title, obj, spec, section) {
  openModal(title, spec.map((s) => ({ ...s, value: obj[s.key] })), (out) => {
    spec.forEach((s) => {
      if (s.type === "number") {
        let v = parseFloat(out[s.key]);
        if (isNaN(v)) return;
        if (s.min != null) v = Math.max(s.min, v);
        if (s.max != null) v = Math.min(s.max, v);
        obj[s.key] = v;
      } else obj[s.key] = out[s.key];
    });
    commit(section);
  });
}
function listEditor(cfg) {
  const scrim = document.createElement("div");
  scrim.className = "modal-scrim cpa-dash";
  scrim.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(cfg.title)}">
    <h3>${esc(cfg.title)}</h3>
    <div class="modal-body" id="le-body" style="display:block;"></div>
    <div class="modal-foot">
      <button class="btn" data-act="add" type="button">+ Add</button>
      <button class="btn primary" data-act="close" type="button">Done</button>
    </div></div>`;
  document.body.appendChild(scrim);
  const body = scrim.querySelector("#le-body");
  const close = () => scrim.remove();
  scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); });
  scrim.querySelector('[data-act="close"]').onclick = close;
  function editRow(i) {
    const row = i == null ? cfg.blank() : cfg.arr[i];
    openModal(i == null ? "Add — " + cfg.title : "Edit — " + cfg.title, cfg.fields(row), (out) => {
      cfg.write(row, out);
      if (i == null) cfg.arr.push(row);
      commit(cfg.section);
      build();
    });
  }
  function build() {
    body.innerHTML = cfg.arr.length ? cfg.arr.map((row, i) => `
      <div class="le-row"><span>${esc(cfg.rowLabel(row))}</span>
        <span class="row-actions">
          <button type="button" data-e="${i}" title="Edit" aria-label="Edit entry">${PENCIL}</button>
          <button type="button" data-d="${i}" title="Delete" aria-label="Delete entry">${TRASH}</button>
        </span></div>`).join("") : `<p class="muted">Nothing recorded yet — use “Add”.</p>`;
    body.querySelectorAll("[data-e]").forEach((b) => (b.onclick = () => editRow(+b.dataset.e)));
    body.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => {
      const i = +b.dataset.d;
      confirmModal("Delete “" + cfg.rowLabel(cfg.arr[i]) + "”?", () => { cfg.arr.splice(i, 1); commit(cfg.section); build(); });
    }));
  }
  scrim.querySelector('[data-act="add"]').onclick = () => editRow(null);
  build();
}

/* ============ sub-tabs + generic register panel ============ */
const SUBTAB = {};
function subtabStrip(section, tabs) {
  const cur = SUBTAB[section] || tabs[0].id;
  return `<div class="subtabs" role="tablist" aria-label="Sections">${tabs.map((t) => {
    const on = t.id === cur;
    return `<button type="button" role="tab" aria-selected="${on}" data-subtab="${section}:${t.id}" class="${on ? "active" : ""}">${esc(t.label)}</button>`;
  }).join("")}</div>`;
}
function wireSubtabs(host) {
  host.querySelectorAll("[data-subtab]").forEach((b) => (b.onclick = () => {
    const [section, tab] = b.dataset.subtab.split(":");
    SUBTAB[section] = tab;
    renderCurrent();
  }));
}

/* A read table + Import/Manage buttons wired to an editor. cfg:
   { title, hint, columns:[{label,cls}], rows:()=>arr, cell:(row)=>[htmlCell,…],
     manage:()=>void, importKey?, stats?:()=>[htmlTile,…] } */
/* Bulk filter + multi-select state, kept outside mountRegister so it survives
   the full-innerHTML re-renders this app does after every change. Opt-in via
   cfg.bulkKey — every existing mountRegister call that doesn't set it renders
   exactly as before. */
const BULK_STATE = {};
function bulkState(key) { return (BULK_STATE[key] ||= { selected: new Set(), filter: null, filterSeen: new Set(), filterOpen: false }); }
function filterPopoverHtml(values, activeSet, label) {
  return `<div class="reg-filter-pop" data-reg-filterpop>
    <div class="reg-filter-head">${esc(label)}<span><button type="button" data-fall>All</button> · <button type="button" data-fnone>None</button></span></div>
    ${values.map((v) => `<label><input type="checkbox" data-fval="${esc(v)}" ${activeSet.has(v) ? "checked" : ""}> ${esc(v)}</label>`).join("")}
  </div>`;
}

function mountRegister(host, cfg) {
  const allRows = cfg.rows();
  const bulk = cfg.bulkKey ? bulkState(cfg.bulkKey) : null;      // filtering — available to everyone
  const canDelete = bulk && CAN_EDIT;                            // selecting + deleting — editors only
  const rid = cfg.rowId || ((r) => r._id);

  let rows = allRows;
  let distinctVals = [];
  if (bulk && cfg.filterCol != null) {
    distinctVals = [...new Set(allRows.map((r) => r[cfg.filterCol]).filter((v) => v != null && v !== ""))];
    distinctVals.forEach((v) => { if (!bulk.filterSeen.has(v)) { bulk.filterSeen.add(v); (bulk.filter ||= new Set()).add(v); } });
    if (!bulk.filter) bulk.filter = new Set(distinctVals);
    rows = allRows.filter((r) => bulk.filter.has(r[cfg.filterCol]));
  }

  // Free-text search (opt-in via cfg.search): every word typed must appear somewhere in the
  // row's data — names, refs, masked IDs, household, contact, notes — in any order.
  // Quick toggles (opt-in via cfg.toggles: [{key,label,test}]) — each narrows the list to rows passing `test`.
  const togs = cfg.toggles || [];
  const tstate = togs.length ? bulkState(cfg.bulkKey || "toggle:" + cfg.title) : null;
  if (tstate) { tstate.tog ||= {}; togs.forEach((t) => { if (tstate.tog[t.key]) rows = rows.filter(t.test); }); }
  const sstate = cfg.search ? bulkState(cfg.bulkKey || "search:" + cfg.title) : null;
  const q = sstate ? (sstate.q || "").trim().toLowerCase() : "";
  const pool = rows;
  if (q) {
    const words = q.split(/\s+/);
    rows = pool.filter((r) => {
      const hay = (Array.isArray(r) ? r : Object.values(r)).filter((v) => typeof v === "string" || typeof v === "number").join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }

  const selectedCount = canDelete ? [...bulk.selected].filter((id) => rows.some((r) => String(rid(r)) === id)).length : 0;
  const allChecked = canDelete && rows.length > 0 && rows.every((r) => bulk.selected.has(String(rid(r))));

  const tools = [];
  if (sstate) tools.push(`<span class="reg-search-wrap"><input type="search" class="reg-search" data-reg-search autocomplete="off"
      placeholder="${esc(cfg.search === true ? "Search this list…" : cfg.search)}" value="${esc(sstate.q || "")}" aria-label="Search ${esc(cfg.title)}">${q ? `<span class="hint reg-search-n">${rows.length} of ${pool.length}</span>` : ""}</span>`);
  togs.forEach((t) => {
    const on = !!tstate.tog[t.key], n = allRows.filter(t.test).length;
    tools.push(`<button class="btn${on ? " active" : ""}" data-reg-tog="${esc(t.key)}" type="button" aria-pressed="${on}" title="${on ? "Showing only these — click to show everyone" : "Show only these"}">${esc(t.label)} (${n})</button>`);
  });
  if (CAN_EDIT && cfg.addNew) tools.push(`<button class="btn primary" data-reg-add type="button">+ ${esc(cfg.addNew.label)}</button>`);
  if (CAN_EDIT && cfg.importKey) tools.push(`<button class="btn" data-reg-import type="button">Import CSV / Excel</button>`);
  if (bulk && distinctVals.length > 1) {
    const on = bulk.filter.size < distinctVals.length;
    tools.push(`<button class="btn${on ? " active" : ""}" data-reg-filter type="button">Filter${on ? ` · ${bulk.filter.size}/${distinctVals.length}` : ""}</button>`);
  }
  if (CAN_EDIT) tools.push(`<button class="btn" data-reg-manage type="button">Manage</button>`);
  if (CAN_EDIT && cfg.extraTools) tools.push(...cfg.extraTools);
  if (canDelete) tools.push(`<button class="btn danger" data-reg-delsel type="button"${selectedCount ? "" : " disabled"}>Delete selected${selectedCount ? ` (${selectedCount})` : ""}</button>`);

  host.innerHTML = `
    ${cfg.stats ? `<div class="grid grid-4">${cfg.stats().join("")}</div>` : ""}
    <div class="card-head" style="margin:${cfg.stats ? "18px" : "2px"} 0 10px;">
      <div><h3 style="font-size:13px;">${esc(cfg.title)}</h3>${cfg.hint ? `<span class="hint">${esc(cfg.hint)}</span>` : ""}</div>
      <span style="display:flex;gap:6px;position:relative;flex-wrap:wrap;justify-content:flex-end;align-items:center;">${tools.join("")}
        ${bulk && distinctVals.length > 1 && bulk.filterOpen ? filterPopoverHtml(distinctVals, bulk.filter, cfg.filterLabel || "Filter") : ""}
      </span>
    </div>
    <div class="table-wrap${rows.length > 12 ? " scroll" : ""}"><table>
      <thead><tr>
        ${canDelete ? `<th class="chk"><input type="checkbox" data-reg-selall ${allChecked ? "checked" : ""} aria-label="Select all"></th>` : ""}
        ${cfg.columns.map((c) => `<th class="${c.cls || ""}">${esc(c.label)}</th>`).join("")}
      </tr></thead>
      <tbody>${rows.length
        ? rows.map((r) => {
            const id = String(rid(r));
            const chk = canDelete ? `<td class="chk"><input type="checkbox" data-reg-sel="${esc(id)}" ${bulk.selected.has(id) ? "checked" : ""} aria-label="Select row"></td>` : "";
            return `<tr>${chk}${cfg.cell(r).map((cell, i) => `<td class="${cfg.columns[i].cls || ""}">${cell}</td>`).join("")}</tr>`;
          }).join("")
        : emptyRow(cfg.columns.length + (canDelete ? 1 : 0), q ? `No match for “${sstate.q.trim()}” — try fewer or shorter words.` : (cfg.empty || "Nothing recorded yet."))}</tbody>
    </table></div>`;
  const si = host.querySelector("[data-reg-search]");
  if (si) {
    si.oninput = () => {
      sstate.q = si.value;
      clearTimeout(sstate.timer);
      sstate.timer = setTimeout(() => {
        const pos = si.selectionStart;
        if (cfg.rerender) cfg.rerender(); else mountRegister(host, cfg);
        const n = host.querySelector("[data-reg-search]");
        if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} }
      }, 150);
    };
    si.onkeydown = (e) => { if (e.key === "Escape" && si.value) { si.value = ""; si.oninput(); } };
  }
  host.querySelectorAll("[data-reg-tog]").forEach((b) => (b.onclick = () => {
    tstate.tog[b.dataset.regTog] = !tstate.tog[b.dataset.regTog];
    if (cfg.rerender) cfg.rerender(); else mountRegister(host, cfg);
  }));
  const ab = host.querySelector("[data-reg-add]");
  if (ab) ab.onclick = () => {
    const ed = cfg.addNew.editor();
    const row = ed.blank();
    openModal("Add — " + cfg.addNew.label.replace(/^Add /i, ""), ed.fields(row), (out) => {
      ed.write(row, out);
      ed.arr.push(row);
      if (cfg.addNew.after) cfg.addNew.after(row);
      renderCurrent();
      commit(ed.section);
      toast(`${cfg.addNew.label.replace(/^Add /i, "").replace(/^./, (c) => c.toUpperCase())} added.`);
    }, "Add");
  };
  const mb = host.querySelector("[data-reg-manage]");
  if (mb) mb.onclick = cfg.manage;
  const ib = host.querySelector("[data-reg-import]");
  if (ib) ib.onclick = () => importModal(IMPORT[cfg.importKey]);

  if (canDelete) {
    host.querySelectorAll("[data-reg-sel]").forEach((cb) => (cb.onclick = () => {
      if (cb.checked) bulk.selected.add(cb.dataset.regSel); else bulk.selected.delete(cb.dataset.regSel);
      cfg.rerender();
    }));
    const selAll = host.querySelector("[data-reg-selall]");
    if (selAll) selAll.onclick = () => {
      rows.forEach((r) => { const id = String(rid(r)); if (selAll.checked) bulk.selected.add(id); else bulk.selected.delete(id); });
      cfg.rerender();
    };
    const delBtn = host.querySelector("[data-reg-delsel]");
    if (delBtn) delBtn.onclick = () => {
      const ids = new Set([...bulk.selected].filter((id) => rows.some((r) => String(rid(r)) === id)));
      if (!ids.size) return;
      confirmModal(`Delete ${ids.size} selected record${ids.size > 1 ? "s" : ""}? This can't be undone.`, () => {
        const arr = cfg.rows();
        for (let i = arr.length - 1; i >= 0; i--) { if (ids.has(String(rid(arr[i])))) arr.splice(i, 1); }
        ids.forEach((id) => bulk.selected.delete(id));
        commit(cfg.section);   // commit() re-renders internally once the save round-trips
        toast(`Deleted ${ids.size} record${ids.size > 1 ? "s" : ""}.`);
      });
    };
  }
  if (bulk) {
    const filterBtn = host.querySelector("[data-reg-filter]");
    if (filterBtn) filterBtn.onclick = () => { bulk.filterOpen = !bulk.filterOpen; cfg.rerender(); };
    const pop = host.querySelector("[data-reg-filterpop]");
    if (pop) {
      pop.querySelectorAll("[data-fval]").forEach((cb) => (cb.onchange = () => {
        if (cb.checked) bulk.filter.add(cb.dataset.fval); else bulk.filter.delete(cb.dataset.fval);
        cfg.rerender();
      }));
      pop.querySelector("[data-fall]").onclick = () => { bulk.filter = new Set(distinctVals); cfg.rerender(); };
      pop.querySelector("[data-fnone]").onclick = () => { bulk.filter = new Set(); cfg.rerender(); };
    }
  }
  if (cfg.afterRender) cfg.afterRender(host);
}

/* ============ section editors ============ */
function nextActionRef() {
  const yr = new Date().getFullYear();
  const nums = DATA.actions.map((a) => { const m = /(\d+)\s*$/.exec(a[0] || ""); return m ? +m[1] : 0; });
  return `CPA360-ACT-${yr}-${String(Math.max(0, ...nums) + 1).padStart(3, "0")}`;
}
function householdMaxSeq() {
  return Math.max(0, ...DATA.beneficiaryCentre.households.map((h) => { const m = /(\d+)\s*$/.exec(h[0] || ""); return m ? +m[1] : 0; }));
}
function nextHouseholdRef() { return `MCPA-${String(householdMaxSeq() + 1).padStart(3, "0")}`; }
/* Enforced ID masking: keeps only the last 4 characters typed, replaces the
   rest with *. Idempotent — re-saving an already-masked value (e.g. ****1234)
   produces the same result, so it's safe to run on every save. */
function maskId(raw) {
  const s = (raw || "").trim();
  if (s.length <= 4) return s;
  return "*".repeat(s.length - 4) + s.slice(-4);
}
function editAction(ref) {
  const a = ref ? DATA.actions.find((x) => x[0] === ref) : null;
  openModal(a ? "Edit action" : "Add action", [
    { key: "action", label: "Action", type: "textarea", value: a ? a[2] : "", required: true },
    { key: "category", label: "Category", type: "select", options: ACTION_CATEGORIES, value: a ? a[1] : ACTION_CATEGORIES[0] },
    { key: "owner", label: "Owner", type: "text", value: a ? a[3] : "" },
    { key: "due", label: "Due date", type: "date", value: a ? a[4] : "" },
    { key: "status", label: "Status", type: "select", options: ACTION_STATUSES, value: a ? a[5] : "Not Started" },
  ], (out) => {
    if (a && out.status === "Completed" && a[5] !== "Completed" && docCount("action", a._id) === 0) {
      toast("Attach a document to this action before marking it Completed.", true);
      return false;
    }
    if (a) { a[1] = out.category; a[2] = out.action; a[3] = out.owner; a[4] = out.due; a[5] = out.status; }
    else DATA.actions.push([nextActionRef(), out.category, out.action, out.owner, out.due, out.status]);
    commit("actions");
  });
}
function deleteAction(ref) {
  const a = DATA.actions.find((x) => x[0] === ref);
  confirmModal(`Delete action "${((a && a[2]) || "").slice(0, 60)}"?`, () => {
    DATA.actions = DATA.actions.filter((x) => x[0] !== ref);
    commit("actions");
  });
}
function editIdentity() {
  const c = DATA.cpa;
  openModal("Edit CPA identity", [
    { key: "name", label: "Legal name", type: "text", value: c.name, required: true },
    { key: "reg", label: "Registration no.", type: "text", value: c.reg },
    { key: "region", label: "Region", type: "text", value: c.region },
    { key: "established", label: "Year established", type: "number", value: c.established },
    { key: "landExtent", label: "Land extent (ha)", type: "number", value: c.landExtent },
    { key: "portions", label: "Registered portions", type: "number", value: c.portions },
    { key: "members", label: "Verified members", type: "number", value: c.members },
  ], (out) => {
    c.name = out.name; c.reg = out.reg; c.region = out.region;
    c.established = +out.established || c.established;
    c.landExtent = +out.landExtent || c.landExtent;
    c.portions = +out.portions || c.portions;
    c.members = +out.members || c.members;
    commit("cpa");
  });
}
function editCommittee() {
  listEditor({
    title: "EXCO & office bearers", arr: DATA.committee, section: "committee",
    rowLabel: (r) => `${r[1] || "—"} · ${r[0]} (${r[3] || "EXCO"})`,
    blank: () => ["Additional Member", "", new Date().getFullYear() + " – present", "EXCO"],
    fields: (r) => [
      { key: "body", label: "Body", type: "select", options: ["EXCO", "Office Bearer", "Sub-committee"], value: r[3] || "EXCO" },
      { key: "role", label: "Role / portfolio", type: "text", value: r[0], required: true },
      { key: "name", label: "Name", type: "text", value: r[1], required: true },
      { key: "term", label: "Term", type: "text", value: r[2] },
    ],
    write: (r, o) => { r[0] = o.role; r[1] = o.name; r[2] = o.term; r[3] = o.body || "EXCO"; },
  });
}
function editMasterFile() {
  openModal("Master File completeness (%)",
    DATA.masterFile.map((r, i) => ({ key: "c" + i, label: r[1], type: "number", value: r[3], min: 0, max: 100 })),
    (out) => {
      DATA.masterFile.forEach((r, i) => {
        const v = parseFloat(out["c" + i]);
        if (!isNaN(v)) r[3] = Math.max(0, Math.min(100, v));
      });
      commit("masterfile");
    });
}
function editBeneficiary() {
  objectEditor("Beneficiary register figures", DATA.beneficiary, [
    { key: "total", label: "Total registered", type: "number", min: 0 },
    { key: "verified", label: "Verified", type: "number", min: 0 },
    { key: "pending", label: "Pending verification", type: "number", min: 0 },
    { key: "disputed", label: "Disputed", type: "number", min: 0 },
    { key: "female", label: "Female members", type: "number", min: 0 },
    { key: "male", label: "Male members", type: "number", min: 0 },
    { key: "households", label: "Households represented", type: "number", min: 0 },
    { key: "succession", label: "Succession cases pending", type: "number", min: 0 },
  ], "beneficiary");
}
function editLand() {
  listEditor({
    title: "Land portions", arr: DATA.assets.land, section: "land",
    rowLabel: (r) => `${r[0]} — ${r[1] || "—"} (${(+r[2] || 0).toLocaleString()} ha)`,
    blank: () => ["Portion " + (DATA.assets.land.length + 1), "", 0, "", "Active"],
    fields: (r) => [
      { key: "portion", label: "Portion", type: "text", value: r[0], required: true },
      { key: "use", label: "Primary use", type: "text", value: r[1] },
      { key: "ha", label: "Extent (ha)", type: "number", value: r[2], min: 0 },
      { key: "lease", label: "Lease / tenure", type: "text", value: r[3] },
      { key: "status", label: "Status", type: "select", options: ["Active", "Under Renewal", "Vacant", "Disputed"], value: r[4] },
    ],
    write: (r, o) => { r[0] = o.portion; r[1] = o.use; r[2] = parseFloat(o.ha) || 0; r[3] = o.lease; r[4] = o.status; },
  });
}
function editLeases() {
  listEditor({
    title: "Land leases", arr: DATA.assets.leases, section: "leases",
    rowLabel: (r) => `${r[0] || "—"} — ${r[1] || "—"} (${(+r[3] || 0).toLocaleString()} ha)`,
    blank: () => ["", "", "", 0, "", "", 0, "Active"],
    fields: (r) => [
      { key: "party", label: "Lessee / party", type: "text", value: r[0], required: true },
      { key: "portion", label: "Land / portion", type: "text", value: r[1] },
      { key: "use", label: "Land use", type: "text", value: r[2] },
      { key: "ha", label: "Area (ha)", type: "number", value: r[3], min: 0 },
      { key: "start", label: "Start date", type: "text", value: r[4] },
      { key: "end", label: "End date", type: "text", value: r[5] },
      { key: "rental", label: "Annual rental (R)", type: "number", value: r[6], min: 0 },
      { key: "status", label: "Status", type: "select", options: ["Active", "Under Negotiation", "Expiring Soon", "Expired", "Terminated"], value: r[7] },
    ],
    write: (r, o) => {
      r[0] = o.party; r[1] = o.portion; r[2] = o.use; r[3] = parseFloat(o.ha) || 0;
      r[4] = o.start; r[5] = o.end; r[6] = parseFloat(o.rental) || 0; r[7] = o.status;
    },
  });
}
function editAllocations() {
  listEditor({
    title: "Land allocated to beneficiaries", arr: DATA.assets.allocations, section: "allocations",
    rowLabel: (r) => `${r[0] || "—"} — ${r[1] || "—"} (${(+r[3] || 0).toLocaleString()} ha)`,
    blank: () => ["", "", "", 0, "", "", "Active"],
    fields: (r) => [
      { key: "beneficiary", label: "Beneficiary / household", type: "text", value: r[0], required: true },
      { key: "portion", label: "Land / portion", type: "text", value: r[1] },
      { key: "purpose", label: "Purpose", type: "text", value: r[2] },
      { key: "ha", label: "Area (ha)", type: "number", value: r[3], min: 0 },
      { key: "date", label: "Allocated on", type: "text", value: r[4] },
      { key: "ref", label: "Agreement ref.", type: "text", value: r[5] },
      { key: "status", label: "Status", type: "select", options: ["Active", "Pending", "Under Dispute", "Revoked"], value: r[6] },
    ],
    write: (r, o) => {
      r[0] = o.beneficiary; r[1] = o.portion; r[2] = o.purpose; r[3] = parseFloat(o.ha) || 0;
      r[4] = o.date; r[5] = o.ref; r[6] = o.status;
    },
  });
}
/* Asset register — one line per item (or a group of identical items: quantity > 1), covering every asset the
   CPA owns: administration and office, ICT gadgets, vehicles, plant, farm equipment.
   Row: [0 item/description, 1 quantity, 2 condition, 3 category, 4 asset no., 5 make/brand, 6 model, 7 serial no.,
   8 location, 9 custodian, 10 purchase date, 11 cost (R), 12 supplier / invoice, 13 warranty until, 14 status, 15 notes] */
const ASSET_CATEGORIES = ["Administration", "Office furniture & equipment", "ICT & gadgets", "Vehicles", "Plant & machinery",
  "Farm equipment & tools", "Security equipment", "Other"];
const ASSET_CONDITIONS = ["New", "Good", "Fair", "Poor", "Not working"];
const ASSET_STATUSES = ["In use", "In storage", "Under repair", "Lost / stolen", "Disposed / written off"];
const ASSET_GONE = ["Lost / stolen", "Disposed / written off"];
const assetSerialKey = (s) => String(s || "").replace(/[\s\-_/]/g, "").toUpperCase();
function nextAssetNo() {
  const n = Math.max(0, ...(DATA.assets.movable || []).map((r) => +(/(\d+)\s*$/.exec(r[4] || "") || [])[1] || 0));
  return "AST-" + String(n + 1).padStart(4, "0");
}
const withCurrent = (opts, v) => (v && !opts.includes(v) ? [...opts, v] : opts);
const ASSET_EDITOR = () => ({
  title: "Asset register", arr: DATA.assets.movable, section: "movable",
  rowLabel: (r) => `${r[4] || "—"} — ${r[0] || "(no description)"}${r[7] ? " · S/N " + r[7] : ""}`,
  blank: () => ["", 1, "Good", "", nextAssetNo(), "", "", "", "", "", "", "", "", "", "In use", ""],
  fields: (r) => [
    { key: "cat", label: "Category", type: "select", options: withCurrent(["", ...ASSET_CATEGORIES], r[3]), value: r[3] || "" },
    { key: "desc", label: "Item / description (e.g. Laptop, Office desk, Toyota Hilux bakkie)", type: "text", value: r[0], required: true },
    { key: "no", label: "Asset no. / tag", type: "text", value: r[4] },
    { key: "make", label: "Make / brand", type: "text", value: r[5] },
    { key: "model", label: "Model", type: "text", value: r[6] },
    { key: "serial", label: "Serial no. (or IMEI / VIN / engine no.)", type: "text", value: r[7] },
    { key: "qty", label: "Quantity (1 for an item with its own serial number)", type: "number", value: r[1], min: 0 },
    { key: "loc", label: "Location (office, store room, farm…)", type: "text", value: r[8] },
    { key: "cust", label: "Custodian — person responsible / using it", type: "text", value: r[9] },
    { key: "bought", label: "Purchase / acquisition date", type: "date", value: r[10] },
    { key: "cost", label: "Cost (R) — total for this line", type: "number", value: r[11], min: 0 },
    { key: "supplier", label: "Supplier / invoice no.", type: "text", value: r[12] },
    { key: "warranty", label: "Warranty until", type: "date", value: r[13] },
    { key: "cond", label: "Condition", type: "select", options: withCurrent(ASSET_CONDITIONS, r[2]), value: r[2] || "Good" },
    { key: "status", label: "Status", type: "select", options: withCurrent(ASSET_STATUSES, r[14]), value: r[14] || "In use" },
    { key: "notes", label: "Notes", type: "textarea", value: r[15] },
  ],
  write: (r, o) => {
    r[0] = o.desc; r[1] = Math.max(0, Math.round(parseFloat(o.qty))) || (o.serial ? 1 : 0); r[2] = o.cond; r[3] = o.cat;
    r[4] = o.no; r[5] = o.make; r[6] = o.model; r[7] = (o.serial || "").trim(); r[8] = o.loc; r[9] = o.cust;
    r[10] = o.bought; r[11] = o.cost === "" || o.cost == null ? "" : parseFloat(o.cost) || 0; r[12] = o.supplier; r[13] = o.warranty;
    r[14] = o.status; r[15] = o.notes;
    const k = assetSerialKey(r[7]);
    const dup = k && (DATA.assets.movable || []).find((x) => x !== r && assetSerialKey(x[7]) === k);
    if (dup) toast(`Serial no. ${r[7]} is also on ${dup[4] || dup[0]} — check for a duplicate.`, true);
  },
});
function editMovable() { listEditor(ASSET_EDITOR()); }
function editAssetRow(r) {
  const cfg = ASSET_EDITOR();
  openModal("Edit asset — " + (r[4] || r[0] || ""), cfg.fields(r), (o) => { cfg.write(r, o); renderCurrent(); commit(cfg.section); });
}
/* ============ Timber Permit workflow (Permits & Licences) ============
   A permit row can carry an optional application→verification→issuance
   workflow, used when commodity = "Timber" (water use / grazing /
   environmental permits just ignore these fields and behave exactly as
   before). Modelled on the real DFFE "Application for a Licence Regarding
   Protected/Indigenous Trees" (National Forests Act 84 of 1998) structure —
   applicant particulars, site description, species/quantity table, method
   statement, attachments checklist, declaration, office-use verification —
   but generated as the CPA's OWN internal permit, not a government form:
   it explicitly does not replace any statutory licence the applicant may
   still need. */
const PERMIT_COMMODITIES = ["Other", "Timber", "Water Use", "Grazing", "Environmental"];
const PERMIT_STAGES = ["Not Started", "Form Downloaded", "Application Submitted", "Under Verification", "Approved", "Rejected", "Issued"];
const PERMIT_PURPOSES = ["Commercial sale", "Own use", "Land clearing", "Other"];

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function permitDocCss() {
  const primary = DATA.cpa.brandPrimary || "#1c3a68";
  const secondary = DATA.cpa.brandSecondary || "#2f7d4f";
  return `
    body{font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:11pt;color:#1f1f1f;line-height:1.45;margin:2.2cm 2cm;}
    .hdr{border-bottom:2.5pt solid ${primary};padding-bottom:6pt;margin-bottom:16pt;display:flex;align-items:center;gap:12pt;}
    .hdr-logo{max-height:46pt;max-width:150pt;}
    .brand{font-size:8.5pt;letter-spacing:1.6pt;text-transform:uppercase;color:${secondary};font-weight:bold;}
    h1{font-size:16pt;color:${primary};margin:3pt 0 2pt;}
    .sub{color:#555;font-size:9.5pt;margin:0;}
    h2{font-size:11.5pt;color:#fff;background:${primary};padding:4pt 8pt;margin:14pt 0 6pt;}
    p{margin:4pt 0;}
    table{border-collapse:collapse;width:100%;margin:6pt 0;font-size:9.5pt;}
    th,td{border:.75pt solid #b3b3b3;padding:5pt 7pt;text-align:left;vertical-align:top;}
    th{background:#eef2f7;color:${primary};}
    .fill{color:#8a8a8a;}
    .note{font-size:9pt;color:#666;font-style:italic;}
    .warn{font-size:9.5pt;background:#fff6e5;border:.75pt solid #e8c468;padding:8pt 10pt;margin:10pt 0;}
    .foot{margin-top:22pt;border-top:.75pt solid #d8d8d8;padding-top:6pt;font-size:8.5pt;color:#777;}
    .sig td{height:32pt;}
    .cert{border:3pt double ${primary};padding:22pt;margin-top:10pt;}
    .cert h1{text-align:center;font-size:20pt;}
    .cert .no{text-align:center;font-size:11pt;color:${secondary};font-weight:bold;letter-spacing:1pt;margin-bottom:14pt;}
  `;
}
const PERMIT_FOOT = "This document is issued under the CPA's own institutional governance and does not replace any licence required by the National Forests Act, 84 of 1998, or other applicable legislation.";
function permitDocShell(title, sub, bodyHtml, foot) {
  const logo = DATA.cpa.logoDataUrl ? `<img class="hdr-logo" src="${DATA.cpa.logoDataUrl}" alt="">` : "";
  const cpaName = esc(DATA.cpa.name || "");
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${esc(title)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>${permitDocCss()}</style></head>
<body>
<div class="hdr">${logo}<div><div class="brand">${cpaName || "CPA360&trade;"}</div><h1>${esc(title)}</h1><p class="sub">${esc(sub || "")}</p></div></div>
${bodyHtml}
<div class="foot">${cpaName} &middot; generated by CPA360&trade; &mdash; A GAD Foundation Programme.
${DATA.cpa.brandFooter ? esc(DATA.cpa.brandFooter) + " &middot; " : ""}${esc(foot == null ? PERMIT_FOOT : foot)}</div>
</body></html>`;
}
function nextPermitNumber() {
  const yr = new Date().getFullYear();
  const nums = (DATA.assets.permits || [])
    .filter((p) => p[11] && p[11].startsWith(`TMB-${yr}-`))
    .map((p) => +p[11].split("-")[2] || 0);
  return `TMB-${yr}-${String(Math.max(0, ...nums) + 1).padStart(3, "0")}`;
}
function permitApplicationBodyHtml(r) {
  const field = (label, val) => `<tr><td style="width:36%;font-weight:600;">${esc(label)}</td><td>${val ? esc(val) : '<span class="fill">________________________________</span>'}</td></tr>`;
  return `
<p class="warn"><b>Please read carefully.</b> This is ${esc(DATA.cpa.name || "the CPA")}'s own internal permit application for
harvesting timber on its communal land. Completing and lodging this form does <b>not</b> exempt the applicant from any
licence required under the National Forests Act, 84 of 1998, or other legislation (e.g. NEMA, provincial permits) — the
applicant remains solely responsible for their own statutory compliance.</p>

<h2>A &nbsp;Particulars of Applicant</h2>
<table>
  ${field("Full name of applicant", r[4])}
  ${field("ID or passport number", "")}
  ${field("Postal address", "")}
  ${field("Physical address", "")}
  ${field("E-mail address", r[5])}
  ${field("Telephone / cellular number", "")}
  ${field("Are you a CPA member, or a representative/contractor acting for one?", "")}
</table>

<h2>B &nbsp;Site &amp; Harvesting Details</h2>
<table>
  ${field("Portion / site reference", r[6])}
  ${field("Nearest town or village", "")}
  ${field("Period for which the permit is required (from &ndash; to)", r[1])}
  ${field("Purpose of harvesting", r[9])}
</table>

<h2>C &nbsp;Timber Species &amp; Quantity</h2>
<p class="note">Add rows or attach a separate schedule if the space below is not sufficient.</p>
<table>
  <tr><th>No.</th><th>Species (scientific / common name)</th><th>Quantity (estimated volume / number of trees or logs)</th><th>Condition</th></tr>
  ${[1, 2, 3, 4].map((n) => `<tr><td>${n}</td><td>${n === 1 && r[7] ? esc(r[7]) : "&nbsp;"}</td><td>${n === 1 && r[8] ? esc(r[8]) : "&nbsp;"}</td><td>&nbsp;</td></tr>`).join("")}
</table>

<h2>D &nbsp;Method Statement</h2>
<p>How will the harvesting/felling be carried out (method, equipment, timing)?</p>
<p class="fill">_____________________________________________________________________________________</p>
<p>Transport arrangements from the harvesting site to its destination:</p>
<p class="fill">_____________________________________________________________________________________</p>
<p>If for sale — buyer/purchaser name, address and contact details:</p>
<p class="fill">_____________________________________________________________________________________</p>

<h2>E &nbsp;Attachments</h2>
<table>
  <tr><td style="width:80%;">Certified copy of applicant's ID or passport</td><td>Yes&nbsp;&#9744;&nbsp;&nbsp;No&nbsp;&#9744;</td></tr>
  <tr><td>Proof of CPA membership, or authorisation to act as a representative/contractor</td><td>Yes&nbsp;&#9744;&nbsp;&nbsp;No&nbsp;&#9744;</td></tr>
  <tr><td>Site map / GPS coordinates of the harvesting area</td><td>Yes&nbsp;&#9744;&nbsp;&nbsp;No&nbsp;&#9744;</td></tr>
  <tr><td>Any National Forests Act (or other statutory) licence already obtained, or proof an application has been lodged</td><td>Yes&nbsp;&#9744;&nbsp;&nbsp;No&nbsp;&#9744;</td></tr>
  <tr><td>List of buyers/retailers, if the timber is being sold</td><td>Yes&nbsp;&#9744;&nbsp;&nbsp;No&nbsp;&#9744;</td></tr>
</table>

<h2>Declaration by Applicant</h2>
<p>I, the undersigned, declare that all particulars furnished in this application are true and correct, and confirm that I
remain responsible for obtaining any licence required by law before commencing any harvesting activity.</p>
<table class="sig"><tr><th>Signature</th><th>Full name</th><th>Date</th></tr><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></table>

<h2>For CPA use only &mdash; Verification</h2>
<table class="sig">
  <tr><th>Received by</th><th>Date received</th><th>Recommended? (Y/N)</th></tr>
  <tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>
  <tr><th>Approved/rejected by (EXCO / Land Committee)</th><th>Decision</th><th>Date</th></tr>
  <tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr>
</table>`;
}
/* Chairperson / Secretary signatures (Brand Box → Signatures). Printed names come from the
   Governance office-bearers register. */
const sigImg = (which, h = 40) => {
  const u = which === "chair" ? DATA.cpa.chairSig : DATA.cpa.secretarySig;
  return u ? `<img src="${u}" height="${h}" alt="" style="height:${h}px;">` : "";
};
const signerName = (re, notRe) => { const c = (DATA.committee || []).find((x) => re.test(x[0] || "") && !(notRe && notRe.test(x[0] || ""))); return c ? (c[1] || "") : ""; };
const chairName = () => signerName(/chair/i, /vice|deputy/i);
const secName = () => signerName(/secretar/i, /assistant|deputy/i);
const sigCell = (which) => `${sigImg(which)}<div style="font-size:8pt;color:#555;">${esc(which === "chair" ? chairName() : secName())}</div>`;
function permitCertificateBodyHtml(r) {
  const validRange = r[1] ? "Until " + esc(r[1]) : "—";
  return `
<div class="cert">
  <h1>Timber Harvesting Permit</h1>
  <div class="no">Permit No. ${esc(r[11] || "")}</div>
  <p>This permit is issued by <b>${esc(DATA.cpa.name || "the CPA")}</b> to:</p>
  <table>
    <tr><td style="width:36%;font-weight:600;">Holder</td><td>${esc(r[4] || "")}</td></tr>
    <tr><td style="font-weight:600;">Contact</td><td>${esc(r[5] || "")}</td></tr>
    <tr><td style="font-weight:600;">Site / portion</td><td>${esc(r[6] || "")}</td></tr>
    <tr><td style="font-weight:600;">Species authorised</td><td>${esc(r[7] || "")}</td></tr>
    <tr><td style="font-weight:600;">Quantity authorised</td><td>${esc(r[8] || "")}</td></tr>
    <tr><td style="font-weight:600;">Purpose</td><td>${esc(r[9] || "")}</td></tr>
    <tr><td style="font-weight:600;">Valid</td><td>${validRange}</td></tr>
  </table>
  <h2 style="margin-top:14pt;">Conditions</h2>
  <ol>
    <li>This permit is issued under ${esc(DATA.cpa.name || "the CPA")}'s own institutional governance and land-allocation
      authority. It does <b>not</b> constitute, and does not replace, any licence required under the National Forests Act,
      84 of 1998, or any other applicable legislation — the holder remains solely responsible for obtaining any such
      statutory licence before commencing harvesting.</li>
    <li>Harvesting is confined strictly to the species, quantity and site specified above.</li>
    <li>This permit may be suspended or revoked by ${esc(DATA.cpa.name || "the CPA")} for breach of its conditions.</li>
    ${r[12] ? `<li>${esc(r[12])}</li>` : ""}
  </ol>
  <table class="sig" style="margin-top:16pt;"><tr><th>Signature</th><th>Name</th><th>Capacity</th><th>Date issued</th></tr>
    <tr><td>${sigImg("chair")}&nbsp;</td><td>${esc(chairName())}&nbsp;</td><td>Chairperson, EXCO / Land Committee</td><td>${esc(fmtDay(isoDay(new Date())))}</td></tr></table>
</div>`;
}
function printHtmlDoc(title, bodyHtml) {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${permitDocCss()}</style></head>
    <body>${bodyHtml}</body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const w = window.open(url, "_blank");
  if (!w) { toast("Please allow pop-ups to print this document.", true); URL.revokeObjectURL(url); return; }
  w.opener = null;
  w.addEventListener("load", () => { w.print(); setTimeout(() => URL.revokeObjectURL(url), 4000); });
}
function downloadPermitApplication(r) {
  const html = permitDocShell("Timber Harvesting Permit Application", DATA.cpa.name || "", permitApplicationBodyHtml(r));
  downloadFile(`Timber-Permit-Application-${(r[4] || r[0] || "form").replace(/[^\w\- ]+/g, "_")}.doc`, html, "application/msword");
  if (r.__index != null && (DATA.assets.permits[r.__index][10] === "Not Started")) {
    DATA.assets.permits[r.__index][10] = "Form Downloaded";
    commit("permits");
  }
}
function downloadPermitCertificate(r, asPrint) {
  const bodyHtml = permitCertificateBodyHtml(r);
  if (asPrint) { printHtmlDoc(`Permit ${r[11] || ""}`, bodyHtml); return; }
  const html = permitDocShell("Timber Harvesting Permit", `Permit ${r[11] || ""}`, bodyHtml);
  downloadFile(`Timber-Permit-${(r[11] || r[4] || "certificate").replace(/[^\w\- ]+/g, "_")}.doc`, html, "application/msword");
}
function issuePermit(idx) {
  const r = DATA.assets.permits[idx];
  if (!r[11]) r[11] = nextPermitNumber();
  r[10] = "Issued"; r[2] = "Valid";
  if (!r[1]) r[1] = "";
  commit("permits");
  toast(`Permit ${r[11]} issued.`);
  downloadPermitCertificate(r, false);
}
async function emailPermitToApplicant(idx) {
  const r = DATA.assets.permits[idx];
  if (!(r[5] || "").trim()) { toast("Add the applicant's e-mail address first (Manage → edit this row).", true); return; }
  const bodyHtml = permitCertificateBodyHtml(r);
  const html = permitDocShell("Timber Harvesting Permit", `Permit ${r[11] || ""}`, bodyHtml);
  toast("Sending…");
  try {
    await repo.sendPermitEmail({
      orgId, to: r[5], subject: `${DATA.cpa.name || "CPA360"} — Timber Harvesting Permit ${r[11] || ""}`,
      html: `<p>Dear ${esc(r[4] || "Applicant")},</p><p>Please find attached your timber harvesting permit, ${esc(r[11] || "")}.</p>${bodyHtml}`,
      filename: `Timber-Permit-${r[11] || ""}.doc`,
      fileBase64: btoa(unescape(encodeURIComponent(html))),
    });
    await repo.markPermitEmailed(r._id);
    r[13] = new Date().toISOString();
    toast(`Permit emailed to ${r[5]}.`);
    renderCurrent();
  } catch (e) {
    toast("Couldn't send: " + (e.message || e), true);
  }
}
function editPermits() {
  listEditor({
    title: "Permits & licences", arr: DATA.assets.permits, section: "permits",
    rowLabel: (r) => `${r[0] || "—"} — ${r[2]}`,
    blank: () => ["", "", "Not Started", "Other", "", "", "", "", "", "", "Not Started", "", "", ""],
    fields: (r) => [
      { key: "name", label: "Permit / licence", type: "text", value: r[0], required: true },
      { key: "commodity", label: "Commodity", type: "select", options: PERMIT_COMMODITIES, value: r[3] || "Other" },
      { key: "valid", label: "Valid until (or period, e.g. \"12 months\")", type: "text", value: r[1] },
      { key: "status", label: "Status", type: "select", options: ["Valid", "Expiring Soon", "Under Renewal", "Not Started"], value: r[2] },
      { key: "applicantName", label: "Applicant name", type: "text", value: r[4] },
      { key: "applicantEmail", label: "Applicant e-mail (for the issued permit)", type: "text", value: r[5] },
      { key: "siteRef", label: "Site / portion reference", type: "text", value: r[6] },
      { key: "species", label: "Species", type: "text", value: r[7] },
      { key: "quantity", label: "Quantity", type: "text", value: r[8] },
      { key: "purpose", label: "Purpose", type: "select", options: ["", ...PERMIT_PURPOSES], value: r[9] },
      { key: "stage", label: "Workflow stage", type: "select", options: PERMIT_STAGES, value: r[10] || "Not Started" },
      { key: "permitNo", label: "Permit number (auto-assigned on issue if left blank)", type: "text", value: r[11] },
      { key: "decision", label: "Decision / verification notes", type: "textarea", value: r[12] },
    ],
    write: (r, o) => {
      r[0] = o.name; r[1] = o.valid; r[2] = o.status; r[3] = o.commodity;
      r[4] = o.applicantName; r[5] = o.applicantEmail; r[6] = o.siteRef; r[7] = o.species; r[8] = o.quantity;
      r[9] = o.purpose; r[10] = o.stage; r[11] = o.permitNo; r[12] = o.decision;
    },
  });
}
function editFinanceFigures() {
  const f = DATA.finance;
  openModal("Finance figures", [
    { key: "annualBudget", label: "Annual budget (R)", type: "number", value: f.annualBudget },
    { key: "ytdIncomeBudget", label: "YTD income — budget (R)", type: "number", value: f.ytdIncomeBudget },
    { key: "ytdIncomeActual", label: "YTD income — actual (R)", type: "number", value: f.ytdIncomeActual },
    { key: "ytdExpBudget", label: "YTD expenditure — budget (R)", type: "number", value: f.ytdExpBudget },
    { key: "ytdExpActual", label: "YTD expenditure — actual (R)", type: "number", value: f.ytdExpActual },
    { key: "cashBalance", label: "Current cash balance (R)", type: "number", value: f.cashBalance },
    { key: "cashMonths", label: "Cash chart — month labels (comma-separated)", type: "text", value: f.cashMonths.join(", ") },
    { key: "cashTrend", label: "Cash chart — monthly balances (comma-separated R)", type: "textarea", value: f.cashTrend.join(", ") },
  ], (out) => {
    ["annualBudget", "ytdIncomeBudget", "ytdIncomeActual", "ytdExpBudget", "ytdExpActual", "cashBalance"].forEach((k) => {
      const v = parseFloat(out[k]); if (!isNaN(v)) f[k] = v;
    });
    const months = out.cashMonths.split(",").map((s) => s.trim()).filter(Boolean);
    const trend = out.cashTrend.split(",").map((s) => parseFloat(s.trim())).filter((n) => !isNaN(n));
    if (months.length) f.cashMonths = months;
    if (trend.length) f.cashTrend = trend;
    commit("finance");
  });
}
function editCategories() {
  listEditor({
    title: "Budget categories", arr: DATA.finance.categories, section: "categories",
    rowLabel: (r) => `${r[0] || "—"} — ${fmtR(r[2])} / ${fmtR(r[1])}`,
    blank: () => ["", 0, 0],
    fields: (r) => [
      { key: "name", label: "Category", type: "text", value: r[0], required: true },
      { key: "budget", label: "Annual budget (R)", type: "number", value: r[1], min: 0 },
      { key: "actual", label: "YTD actual (R)", type: "number", value: r[2], min: 0 },
    ],
    write: (r, o) => { r[0] = o.name; r[1] = parseFloat(o.budget) || 0; r[2] = parseFloat(o.actual) || 0; },
  });
}
const BUSINESS_CASE_STATES = ["None", "Concept note", "Draft", "Complete", "Approved", "Funded"];
const IMPACT_RATINGS = ["Low", "Medium", "High"];
function editProject(idx) {
  const p = idx == null ? null : DATA.projects[idx];
  openModal(p ? "Edit project" : "Add project", [
    { key: "name", label: "Project", type: "text", value: p ? p[0] : "", required: true },
    { key: "stage", label: "Stage", type: "select", options: PROJECT_STAGES, value: p ? p[1] : "Concept" },
    { key: "budget", label: "Budget (R)", type: "number", value: p ? p[2] : 0, min: 0 },
    { key: "spent", label: "Spent (R)", type: "number", value: p ? p[3] : 0, min: 0 },
    { key: "pct", label: "Progress %", type: "number", value: p ? p[4] : 0, min: 0, max: 100 },
    { key: "status", label: "Status", type: "select", options: PROJECT_STATUSES, value: p ? p[5] : "Not Started" },
    { key: "bc", label: "Business case", type: "select", options: BUSINESS_CASE_STATES, value: p ? p[6] : "None" },
    { key: "funder", label: "Funder", type: "text", value: p ? p[7] : "" },
    { key: "cofund", label: "Co-funding secured (R)", type: "number", value: p ? p[8] : 0, min: 0 },
    { key: "rdy", label: "Funding readiness %", type: "number", value: p ? p[9] : 0, min: 0, max: 100 },
    { key: "impact", label: "Expected impact", type: "select", options: IMPACT_RATINGS, value: p ? p[10] : "Medium" },
  ], (out) => {
    const row = [out.name, out.stage, parseFloat(out.budget) || 0, parseFloat(out.spent) || 0,
      Math.max(0, Math.min(100, parseFloat(out.pct) || 0)), out.status,
      out.bc || "None", out.funder, parseFloat(out.cofund) || 0,
      Math.max(0, Math.min(100, parseFloat(out.rdy) || 0)), out.impact || "Medium"];
    if (p) { row._id = p._id; DATA.projects[idx] = row; }
    else DATA.projects.push(row);
    commit("projects");
  });
}
function deleteProject(idx) {
  confirmModal(`Delete project “${(DATA.projects[idx] || [])[0] || ""}”?`, () => { DATA.projects.splice(idx, 1); commit("projects"); });
}
function editImpactFigures() {
  objectEditor("Impact figures", DATA.impact, [
    { key: "jobsThisYear", label: "Jobs created this year (FTE)", type: "number", min: 0 },
    { key: "jobsCumulative", label: "Cumulative jobs since Gate 2", type: "number", min: 0 },
    { key: "hectaresActive", label: "Hectares under active production", type: "number", min: 0 },
    { key: "hectaresTotal", label: "Total hectares", type: "number", min: 0 },
    { key: "householdsBenefit", label: "Households benefiting", type: "number", min: 0 },
    { key: "householdsTotal", label: "Households represented (total)", type: "number", min: 0 },
    { key: "revenue", label: "Enterprise revenue (R)", type: "number", min: 0 },
    { key: "training", label: "Training beneficiaries", type: "number", min: 0 },
  ], "impact");
}
function editJobsByYear() {
  listEditor({
    title: "Jobs created by year", arr: DATA.impact.jobsByYear, section: "impact",
    rowLabel: (r) => `${r[0]} — ${r[1]} FTE`,
    blank: () => [String(new Date().getFullYear()), 0],
    fields: (r) => [
      { key: "year", label: "Year", type: "text", value: r[0], required: true },
      { key: "jobs", label: "Jobs (FTE)", type: "number", value: r[1], min: 0 },
    ],
    write: (r, o) => { r[0] = o.year; r[1] = parseFloat(o.jobs) || 0; },
  });
}

/* ============ view renderers ============ */
const $ = (id) => container.querySelector("#" + id);
function statTile(label, value, sub, tone) {
  return `<div class="stat-tile"><div class="label">${esc(label)}</div><div class="value num">${esc(value)}</div>${sub ? `<div class="sub ${tone || ""}">${esc(sub)}</div>` : ""}</div>`;
}

const GOV_TABS = [
  { id: "identity", label: "Identity" },
  { id: "exco", label: "EXCO & Office Bearers" },
  { id: "committees", label: "Committees" },
  { id: "resolutions", label: "Resolutions" },
  { id: "meetings", label: "Meetings" },
  { id: "agm", label: "AGM / SGM" },
  { id: "coi", label: "Conflict of Interest" },
  { id: "calendar", label: "Governance Calendar" },
  { id: "reports", label: "Gov. Reports" },
];
const GOV_PANELS = {
  identity: renderGovIdentity, exco: renderGovExco, committees: renderGovCommittees,
  resolutions: renderGovResolutions, meetings: renderGovMeetings, agm: renderGovAgm,
  coi: renderGovCoi, calendar: renderGovCalendar, reports: renderGovReports,
};
function renderProfile() {
  const strip = $("governance-subtabs");
  strip.innerHTML = subtabStrip("governance", GOV_TABS);
  wireSubtabs(strip);
  const cur = SUBTAB.governance || "identity";
  (GOV_PANELS[cur] || renderGovIdentity)($("governance-body"));
}

function renderGovIdentity(host) {
  const c = DATA.cpa;
  const total = scoreTotal();
  const gCur = DATA.gates.find((g) => g.state === "current") || DATA.gates[DATA.gates.length - 1] || { n: "–", name: "—" };
  const now = new Date();
  const overdue = DATA.actions.filter((a) => a[5] === "Overdue");
  const dueSoon = DATA.actions.filter((a) => {
    if (a[5] === "Completed" || !a[4]) return false;
    const days = (new Date(a[4]) - now) / 86400000;
    return days >= 0 && days <= 45;
  });
  const govDom = DATA.score.domains.find((d) => d.name === "Governance") || { achieved: 0, weight: 1 };
  const yrs = new Date().getFullYear() - (+c.established || new Date().getFullYear());
  const overdueGovCal = (DATA.governance.calendar || []).filter((r) => r[2] && new Date(r[2]) < now && r[5] !== "Done").length;

  const parts = [];
  if (overdue.length) parts.push(`<strong>${overdue.length} action${overdue.length > 1 ? "s" : ""} overdue</strong>`);
  if (dueSoon.length) parts.push(`${dueSoon.length} due within 45 days`);
  if (overdueGovCal) parts.push(`${overdueGovCal} governance-calendar item${overdueGovCal > 1 ? "s" : ""} past due`);

  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Governance Score", `${domainScore(govDom)} / ${govDom.weight}`, "Institutional Performance domain", "")}
      ${statTile("Journey Stage", `${gCur.n} of 7`, `${gCur.name}`, "warning")}
      ${statTile("EXCO & Office Bearers", DATA.committee.length, "Elected members on record", "")}
      ${statTile("Sub-committees", (DATA.governance.committees || []).length, "Standing committees", "")}
    </div>
    ${parts.length ? `<div class="callout" style="margin-top:14px;">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3.5 22 20H2z"/><path d="M12 10v4M12 17.2v.1"/></svg>
      <div>Attention needed — ${parts.join(" · ")}. Open the <a href="#/v/actions" style="font-weight:600;text-decoration:underline;">Action Tracker</a>.</div></div>` : ""}
    <div class="grid grid-2" style="margin-top:16px;">
      <div class="card">
        <div class="card-head"><h3>Institutional Identity</h3>${CAN_EDIT ? `<button class="btn" id="gov-edit-identity" type="button">Edit</button>` : ""}</div>
        <dl class="kv">
          <dt>Legal name</dt><dd>${esc(c.name)}</dd>
          <dt>Registration no.</dt><dd class="mono">${esc(c.reg)}</dd>
          <dt>Region</dt><dd>${esc(c.region)}</dd>
          <dt>Established</dt><dd>${esc(c.established)}${c.established ? ` (${yrs} year${yrs === 1 ? "" : "s"} operating)` : ""}</dd>
          <dt>Land extent</dt><dd>${(+c.landExtent || 0).toLocaleString()} ha across ${esc(c.portions)} portions</dd>
          <dt>Verified members</dt><dd>${(+c.members || 0).toLocaleString()}</dd>
        </dl>
      </div>
      <div class="card">
        <div class="card-head"><h3>Office Bearers</h3><span class="hint">${DATA.committee.filter((r) => r[3] === "Office Bearer").length || DATA.committee.length} on record</span></div>
        ${DATA.committee.length ? `<table><tbody>${DATA.committee.map(([role, name, term]) =>
          `<tr><td style="color:var(--ink-2);font-size:12px;">${esc(role)}</td><td style="font-weight:600;">${esc(name)}</td><td style="color:var(--ink-muted);font-size:11.5px;">${esc(term)}</td></tr>`).join("")}</tbody></table>`
          : `<p class="muted">No members recorded — see the EXCO tab.</p>`}
      </div>
    </div>`;
  const eb = host.querySelector("#gov-edit-identity");
  if (eb) eb.onclick = editIdentity;
}

const COMMITTEE_BODIES = ["EXCO", "Office Bearer", "Sub-committee"];
function renderGovExco(host) {
  mountRegister(host, {
    title: "EXCO & Office Bearers", importKey: "committee",
    hint: "The elected Executive Committee and the CPA's office bearers.",
    columns: [{ label: "Body" }, { label: "Role / Portfolio" }, { label: "Name" }, { label: "Term" }],
    rows: () => DATA.committee,
    cell: (r) => [`<span class="pill ${r[3] === "Office Bearer" ? "brand" : "neutral"}">${esc(r[3] || "EXCO")}</span>`,
      esc(r[0]), `<span style="font-weight:600;">${esc(r[1])}</span>`, `<span class="mono">${esc(r[2])}</span>`],
    manage: editCommittee,
  });
}
function renderGovCommittees(host) {
  mountRegister(host, {
    title: "Standing Committees", importKey: "gov_committees",
    columns: [{ label: "Committee" }, { label: "Mandate" }, { label: "Chair" }, { label: "Members", cls: "num" }, { label: "Cadence" }, { label: "Status" }],
    rows: () => DATA.governance.committees,
    empty: "No sub-committees recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span style="color:var(--ink-2);">${esc(r[1])}</span>`,
      esc(r[2]), `<span class="mono">${esc(r[3])}</span>`, esc(r[4]), statusPill(r[5])],
    manage: () => listEditor(GOV_EDITORS.committees()),
  });
}
/* A resolution can always be saved with no attachments — these are two
   optional, independently-tracked evidence slots layered on top of the row
   via the generic documents store (section "resolution" / "resolution-attendance"). */
function resDocCellHtml(refId) {
  const doc = docCount("resolution", refId);
  const att = docCount("resolution-attendance", refId);
  const chip = (kind, icon, n, label) => `<button type="button" class="doc-chip${n ? "" : " missing"}"
      data-res-${kind}="${esc(refId)}" title="${label}${n ? ` — ${n} file${n > 1 ? "s" : ""} attached` : " — missing"}"
      aria-label="${label}${n ? "" : ", missing"}">${icon}${n ? `<span>${n}</span>` : ""}</button>`;
  return `<div class="row-actions doc-chips">
    ${chip("doc", CLIP, doc, "Signed resolution")}
    ${chip("att", ATTENDEES, att, "Attendance register")}
  </div>`;
}
function renderGovResolutions(host) {
  const rows = DATA.governance.resolutions;
  const open = rows.filter((r) => !["Implemented", "Adopted", "Closed"].includes(r[6])).length;
  const missingDoc = rows.filter((r) => docCount("resolution", r._id) === 0).length;
  mountRegister(host, {
    title: "Resolutions Register", importKey: "gov_resolutions",
    hint: "Decisions of the EXCO and general meetings — with their implementation status. Attach the signed resolution and the meeting's attendance register once they're available; a resolution can be recorded before either is ready.",
    stats: () => [
      statTile("Resolutions", rows.length, "On record", ""),
      statTile("Still Open", open, "Not yet implemented", open ? "warning" : "good"),
      statTile("Implemented", rows.length - open, "Closed out", "good"),
      statTile("Missing Signed Copy", missingDoc, "No resolution document attached", missingDoc ? "warning" : "good"),
    ],
    columns: [{ label: "Ref." }, { label: "Date" }, { label: "Meeting" }, { label: "Decision" }, { label: "Responsible" }, { label: "Due" }, { label: "Status" }, { label: "Documents" }],
    rows: () => rows,
    empty: "No resolutions recorded.",
    cell: (r) => [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`, `<span class="mono">${esc(r[1])}</span>`,
      esc(r[2]), `<span style="min-width:220px;display:inline-block;">${esc(r[3])}</span>`, esc(r[4]), `<span class="mono">${esc(r[5])}</span>`,
      statusPill(r[6]), resDocCellHtml(r._id)],
    manage: () => listEditor(GOV_EDITORS.resolutions()),
    afterRender: (h) => {
      h.querySelectorAll("[data-res-doc]").forEach((b) => (b.onclick = () => {
        const r = rows.find((x) => String(x._id) === b.dataset.resDoc);
        attachmentsModal("resolution", r._id, "Signed resolution — " + (r[0] || r[3].slice(0, 40)));
      }));
      h.querySelectorAll("[data-res-att]").forEach((b) => (b.onclick = () => {
        const r = rows.find((x) => String(x._id) === b.dataset.resAtt);
        attachmentsModal("resolution-attendance", r._id, "Attendance register — " + (r[0] || r[3].slice(0, 40)));
      }));
    },
  });
}
/* A meeting can always be saved with no attachment — the scanned attendance
   register is an optional evidence slot layered on top of the row via the
   generic documents store (section "meeting-attendance"), same pattern as
   the Resolutions register's doc chips. */
function meetingDocCellHtml(refId) {
  const att = docCount("meeting-attendance", refId);
  return `<div class="row-actions doc-chips">
    <button type="button" class="doc-chip${att ? "" : " missing"}"
      data-meet-att="${esc(refId)}" title="Attendance register${att ? ` — ${att} file${att > 1 ? "s" : ""} attached` : " — missing"}"
      aria-label="Attendance register${att ? "" : ", missing"}">${ATTENDEES}${att ? `<span>${att}</span>` : ""}</button>
  </div>`;
}
function renderGovMeetings(host) { renderGovMeetingList(host, null); }
function renderGovAgm(host) { renderGovMeetingList(host, ["AGM", "SGM"]); }
function renderGovMeetingList(host, kinds) {
  const all = DATA.governance.meetings;
  const rows = kinds ? all.filter((r) => kinds.includes(r[0])) : all;
  const nextAgm = (DATA.governance.calendar || []).find((r) => /general meeting/i.test(r[0]));
  mountRegister(host, {
    title: kinds ? "AGM / SGM Records" : "Meetings Register", importKey: "gov_meetings",
    hint: (kinds && nextAgm ? `Next AGM due ${nextAgm[2] || "—"}. ` : (kinds ? "Annual and special general meetings. " : "All governance meetings and their minute status. "))
      + "Attach the scanned attendance register once it's available — a meeting can be recorded before it's ready.",
    columns: [{ label: "Type" }, { label: "Date" }, { label: "Venue" }, { label: "Quorum" }, { label: "Attendance", cls: "num" }, { label: "Minutes" }, { label: "Notes" }, { label: "Attendance reg." }],
    rows: () => rows,
    empty: kinds ? "No general meetings recorded." : "No meetings recorded.",
    cell: (r) => [`<span class="pill brand">${esc(r[0])}</span>`, `<span class="mono">${esc(r[1])}</span>`, esc(r[2]),
      statusPill(r[3] || "Pending"), `<span class="mono">${esc(r[4] || "")}</span>`, statusPill(r[5]), `<span style="color:var(--ink-2);">${esc(r[6])}</span>`,
      meetingDocCellHtml(r._id)],
    manage: () => listEditor(GOV_EDITORS.meetings()),
    afterRender: (h) => {
      h.querySelectorAll("[data-meet-att]").forEach((b) => (b.onclick = () => {
        const r = rows.find((x) => String(x._id) === b.dataset.meetAtt);
        attachmentsModal("meeting-attendance", r._id, "Attendance register — " + (r[0] || "Meeting") + " " + (r[1] || ""), {
          accept: "application/pdf,.pdf", label: "Upload the scanned register (PDF)",
          match: /\.pdf$|^application\/pdf$/i, matchMsg: "Please choose a PDF file.",
        });
      }));
    },
  });
}
function renderGovCoi(host) {
  const outstanding = DATA.governance.coi.filter((r) => r[5] === "Outstanding" || r[5] === "Declared").length;
  mountRegister(host, {
    title: "Conflict-of-Interest Register", importKey: "gov_coi",
    hint: "Interests declared by EXCO and committee members, and how each is managed.",
    stats: () => [
      statTile("Declarations", DATA.governance.coi.length, "On record", ""),
      statTile("Open / Declared", outstanding, "Awaiting a management decision", outstanding ? "warning" : "good"),
      statTile("Managed / Recused", DATA.governance.coi.filter((r) => ["Managed", "Recused"].includes(r[5])).length, "Mitigation in place", "good"),
      statTile("Members Covered", new Set(DATA.governance.coi.map((r) => r[0])).size, "Distinct declarants", ""),
    ],
    columns: [{ label: "Member" }, { label: "Position" }, { label: "Interest" }, { label: "Nature" }, { label: "Declared" }, { label: "Status" }],
    rows: () => DATA.governance.coi,
    empty: "No declarations recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, esc(r[1]), esc(r[2]),
      `<span style="color:var(--ink-2);">${esc(r[3])}</span>`, `<span class="mono">${esc(r[4])}</span>`, statusPill(r[5])],
    manage: () => listEditor(GOV_EDITORS.coi()),
  });
}
function renderGovCalendar(host) {
  const now = new Date();
  const rows = [...DATA.governance.calendar].sort((a, b) => String(a[2]).localeCompare(String(b[2])));
  const overdue = rows.filter((r) => r[2] && new Date(r[2]) < now && r[5] !== "Done").length;
  const in60 = rows.filter((r) => { if (!r[2]) return false; const d = (new Date(r[2]) - now) / 86400000; return d >= 0 && d <= 60; }).length;
  mountRegister(host, {
    title: "Governance Calendar", importKey: "gov_calendar",
    hint: "Statutory returns, reporting deadlines and recurring governance events.",
    stats: () => [
      statTile("Calendar Items", rows.length, "Tracked deadlines", ""),
      statTile("Overdue", overdue, "Past the due date", overdue ? "critical" : "good"),
      statTile("Due in 60 days", in60, "Coming up", in60 ? "warning" : "good"),
      statTile("Statutory", rows.filter((r) => r[1] === "Statutory").length, "CIPC / SARS / DALRRD", ""),
    ],
    columns: [{ label: "Item" }, { label: "Category" }, { label: "Due" }, { label: "Recurrence" }, { label: "Responsible" }, { label: "Status" }],
    rows: () => rows,
    empty: "No calendar items recorded.",
    cell: (r) => {
      const late = r[2] && new Date(r[2]) < now && r[5] !== "Done";
      return [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span class="pill neutral">${esc(r[1])}</span>`,
        `<span class="mono" style="${late ? "color:var(--status-critical);font-weight:700;" : ""}">${esc(r[2])}</span>`,
        esc(r[3]), esc(r[4]), statusPill(r[5])];
    },
    manage: () => listEditor(GOV_EDITORS.calendar()),
  });
}

/* ============ Government Reports (Governance → Gov. Reports) ============
   What a CPA owes the Department — the CPA Office / Registrar of Communal
   Property Associations (Dept. of Land Reform and Rural Development). Each row
   is one obligation instance (e.g. "Annual financial statements, FY2025/26");
   the catalogue below holds the legal basis, what goes in the pack, and an
   auto-scan that checks the CPA's own registers for readiness. Annual returns
   fall due two months after the AGM (CPA Act regulations 8, 9 & 11 as applied
   by the Department). This is guidance, not legal advice — the tab says so and
   points users to the CPA Office for prescribed forms.
   "Collaborate" never calls a meeting API (no secrets needed): it deep-links
   into Teams / Google Calendar / Zoom pre-filled, and also offers an .ics file
   and an e-mailed invitation, then stores the join link on the report. */
Object.assign(STATUS_TONE, { "In Preparation": "warning", "Ready to Submit": "good", "Submitted": "good", "Acknowledged": "good", "Queried by Dept": "critical" });
const GOV_REPORT_STATUSES = ["Not Started", "In Preparation", "Ready to Submit", "Submitted", "Acknowledged", "Queried by Dept"];
const GOV_REPORT_VIA = ["Email", "Departmental portal", "Hand delivery", "Courier / post", "Meeting"];
const GOV_REPORT_CATS = ["Statutory", "Registrar-directed", "Programme"];
const GOV_PLATFORMS = ["Microsoft Teams", "Zoom", "Google Meet"];
const GOV_DEPT = "Department of Land Reform and Rural Development";
const GOV_DEPT_SITE = "https://www.dlrrd.gov.za";
const GOV_DONE = ["Submitted", "Acknowledged"];

const pad2 = (n) => String(n).padStart(2, "0");
const isoDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const fmtDay = (s) => (s ? new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString("en-ZA", { day: "2-digit", month: "short", year: "numeric" }) : "");
function addMonthsISO(s, n) {
  const d = new Date(s + "T00:00:00");
  if (isNaN(d)) return "";
  const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return isoDay(d);
}
function isoOffset(d) {
  const off = -d.getTimezoneOffset(), a = Math.abs(off);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:00${off >= 0 ? "+" : "-"}${pad2(Math.floor(a / 60))}:${pad2(a % 60)}`;
}
const utcStamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
function latestAgm() {
  return (DATA.governance.meetings || []).filter((r) => r[0] === "AGM" && r[1]).sort((a, b) => String(b[1]).localeCompare(String(a[1])))[0] || null;
}

const GOV_REPORT_TYPES = [
  { type: "agm_minutes", title: "AGM notice & minutes", category: "Statutory", annual: true,
    basis: "CPA Act regulations (Regs 8, 9 & 11): hold at least one general meeting a year and furnish the Director-General with the required information and documents within two months of the AGM.",
    enclosures: ["Notice of the AGM and proof members were notified", "Signed (or adopted) minutes of the AGM", "Attendance register", "Resolutions passed at the AGM"],
    ready: () => {
      const a = latestAgm();
      if (!a) return { ratio: 0, gaps: ["No AGM recorded — add it under Governance → AGM / SGM"] };
      const gaps = [];
      if (a[5] === "Draft") gaps.push("AGM minutes are still a draft — get them adopted and signed");
      if (a[5] === "Pending") gaps.push("AGM minutes have not been written up yet");
      const att = docCount("meeting-attendance", a._id) > 0;
      if (!att) gaps.push("Scanned attendance register not attached to the AGM record");
      const base = a[5] === "Adopted" ? 1 : a[5] === "Draft" ? 0.6 : 0.2;
      return { ratio: base * 0.85 + (att ? 0.15 : 0), gaps };
    } },
  { type: "committee_return", title: "Governing body (committee) return", category: "Statutory", annual: true,
    basis: "Names — and, where readily available, ID numbers and addresses — of the governing body members elected at the AGM must reach the Director-General within two months of that AGM.",
    enclosures: ["List of governing body members elected at the AGM (name, ID number, address, position)", "Extract of the AGM minutes recording the election", "Certified ID copies where available"],
    ready: () => {
      const c = (DATA.committee || []).filter((r) => (r[1] || "").trim());
      if (!c.length) return { ratio: 0, gaps: ["No office bearers recorded — add them under Governance → EXCO & Office Bearers"] };
      const missing = [["Chairperson", /chair/i], ["Secretary", /secretar/i], ["Treasurer", /treasur/i]].filter(([, re]) => !c.some((r) => re.test(r[0] || ""))).map(([n]) => n);
      return { ratio: 1 - missing.length / 3, gaps: missing.map((n) => `No ${n} recorded`),
        note: "The register holds names and roles — add each member's ID number and address to the return itself." };
    } },
  { type: "afs", title: "Annual financial statements (independently verified)", category: "Statutory", annual: true,
    basis: "Annual balance sheet / financial statements, independently verified, must be furnished to the Director-General within two months of the AGM (CPA Act regulations).",
    enclosures: ["Annual financial statements for the year", "Independent auditor's / reviewer's report", "Members' resolution adopting the statements"],
    ready: () => {
      const afs = DATA.finProc?.afs || [];
      if (!afs.length) return { ratio: 0, gaps: ["No financial year recorded — add one under Finance → Annual Financial Statements"] };
      const latest = [...afs].sort((a, b) => String(b[0]).localeCompare(String(a[0])))[0];
      const by = { "Draft": 0.3, "Under Audit": 0.5, "Audited": 0.85, "Adopted": 0.95, "Filed": 1 };
      const gaps = [];
      if (!["Audited", "Adopted", "Filed"].includes(latest[1])) gaps.push(`FY ${latest[0]} is "${latest[1]}" — the Department expects independently verified statements`);
      if (latest[1] !== "Adopted" && latest[1] !== "Filed") gaps.push("Statements not yet adopted by the members");
      return { ratio: by[latest[1]] ?? 0, gaps };
    } },
  { type: "land_tx", title: "Land transactions report", category: "Statutory", annual: true,
    basis: "CPAs report on land transactions each year (CPA Act regulations). File a nil return if there were none.",
    enclosures: ["Schedule of land transactions in the year (leases, allocations, disposals, encumbrances)", "Copies of lease / allocation agreements concluded", "Members' resolutions approving any disposal"],
    ready: () => {
      const n = (DATA.assets.leases || []).length, m = (DATA.assets.allocations || []).length;
      if (n + m) return { ratio: 1, gaps: [], note: `${n} lease(s) and ${m} allocation(s) are on record — confirm which fall in this reporting year.` };
      return { ratio: 0.5, gaps: ["No leases or allocations recorded — if there were none this year, file a nil return"] };
    } },
  { type: "membership", title: "Membership list update", category: "Statutory", annual: true,
    basis: "The membership list must be updated and furnished to the Director-General every year (CPA Act regulations).",
    enclosures: ["Updated membership register (name, ID number, household, status)", "Changes since the last return (new, deceased, resigned, succession)"],
    ready: () => {
      const reg = DATA.beneficiaryCentre?.register || [];
      if (!reg.length) return { ratio: 0, gaps: ["No members on the register — build it under Beneficiaries"] };
      const ver = reg.filter((r) => /^verified$/i.test(r[9] || "")).length;
      const gaps = ver < reg.length ? [`${reg.length - ver} of ${reg.length} members not yet verified`] : [];
      return { ratio: 0.5 + 0.5 * (ver / reg.length), gaps };
    } },
  { type: "constitution", title: "Constitution amendment lodgement", category: "Statutory", event: true,
    basis: "Changes to the constitution need a special resolution of members (the 2024 Amendment Act sets a 60% majority) and must be lodged with the Registrar. Confirm the prescribed form with the CPA Office.",
    enclosures: ["Amended constitution (clean and track-changes copies)", "Minutes and attendance register of the meeting that adopted it", "Special resolution and voting result (60% threshold)"] },
  { type: "land_disposal", title: "Land disposal / encumbrance notice", category: "Statutory", event: true,
    basis: "Disposing of or encumbering association land needs members' special resolution (60% majority under the 2024 Amendment Act) and the Registrar's involvement as your constitution requires. Confirm the process before signing anything.",
    enclosures: ["Members' special resolution and voting result", "Draft agreement of sale / lease / mortgage", "Valuation or business case supporting the transaction"] },
  { type: "committee_change", title: "Change of office bearers (mid-term)", category: "Statutory", event: true,
    basis: "When office bearers change between AGMs, notify the Registrar of the new governing body members.",
    enclosures: ["Minutes recording the change", "Updated list of governing body members (name, ID number, address)"] },
  { type: "address_change", title: "Change of address / contact details", category: "Statutory", event: true,
    basis: "Keep the Registrar's record of the CPA's address and contact persons current.",
    enclosures: ["Letter / resolution recording the new address and contact persons"] },
  { type: "registrar_query", title: "Response to Registrar query / compliance notice", category: "Registrar-directed", event: true,
    basis: "Reply to any query, compliance notice or intervention request from the CPA Office within the period it sets.",
    enclosures: ["The Registrar's letter or notice", "Written response from the committee", "Supporting records requested"] },
  { type: "programme_progress", title: "Land-reform support programme progress report", category: "Programme", event: true,
    basis: "Required by your support / lease / funding agreement with the Department (e.g. RECAP or land development support). Check the agreement for frequency and format.",
    enclosures: ["Progress report against the approved business plan", "Financial report / expenditure schedule", "Photographs and supporting evidence"] },
];
const govType = (r) => GOV_REPORT_TYPES.find((t) => t.type === r[0]);
function govReadiness(r) {
  const t = govType(r);
  if (!t || !t.ready) return null;
  try { return t.ready(); } catch (e) { return null; }
}
function govEff(r) {
  if (GOV_DONE.includes(r[5])) return r[5];
  if (r[4] && new Date(r[4] + "T23:59:59") < new Date()) return "Overdue";
  return r[5];
}
function govLog(r, what) {
  if (!Array.isArray(r[13])) r[13] = [];
  r[13].push({ at: new Date().toISOString(), what });
}
function govModal(title, bodyHtml, foot, width) {
  const scrim = document.createElement("div");
  scrim.className = "modal-scrim cpa-dash";
  scrim.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="width:min(${width || 600}px,100%);">
    <h3>${esc(title)}</h3><div class="modal-body" style="display:block;">${bodyHtml}</div>
    <div class="modal-foot">${foot || '<button class="btn primary" data-act="close" type="button">Close</button>'}</div></div>`;
  document.body.appendChild(scrim);
  const close = () => { scrim.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); });
  scrim.querySelectorAll('[data-act="close"]').forEach((b) => (b.onclick = close));
  return { scrim, close };
}
async function copyText(t) { try { await navigator.clipboard.writeText(t); return true; } catch (e) { return false; } }
function openMailto(to, subject, body, cc) {
  const mk = (b) => `mailto:${encodeURIComponent(to || "").replace(/%2C/g, ",").replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}${cc ? `&cc=${encodeURIComponent(cc)}` : ""}&body=${encodeURIComponent(b)}`;
  let url = mk(body);
  if (url.length > 1900) {
    copyText(body).then((ok) => toast(ok ? "Long message — full text copied; paste it into the e-mail." : "Long message — use \u201CCopy e-mail text\u201D and paste it in.", false));
    url = mk("(Full text copied to your clipboard — paste it here.)");
  }
  window.location.href = url;
}
function govLetterHead(r) {
  const c = (DATA.governance.contacts || []).find((x) => x[2] === (r && r[9])) || (DATA.governance.contacts || [])[0];
  return `<p>${new Date().toLocaleDateString("en-ZA", { day: "2-digit", month: "long", year: "numeric" })}</p>
    <p><b>The Registrar of Communal Property Associations</b><br>CPA Office<br>${esc(GOV_DEPT)}${c && c[0] ? `<br>Attention: ${esc(c[0])}${c[1] ? ", " + esc(c[1]) : ""}` : ""}${c && c[2] ? `<br>${esc(c[2])}` : ""}</p>`;
}
function govEnclosureTable(rows) {
  let n = 0;
  return `<table><tr><th style="width:8%;">No.</th><th>Document</th><th style="width:14%;">Enclosed</th></tr>${rows.map((r) => {
    const t = govType(r);
    const list = t ? t.enclosures : ["Supporting documents"];
    return `${rows.length > 1 ? `<tr><td colspan="3" style="background:#eef2f7;"><b>${esc(r[1])}${r[3] ? " — " + esc(r[3]) : ""}</b></td></tr>` : ""}${list.map((e) => `<tr><td>${++n}</td><td>${esc(e)}</td><td>&#9744;</td></tr>`).join("")}`;
  }).join("")}</table>`;
}
function govPackBody(rows) {
  const single = rows.length === 1 ? rows[0] : null;
  const subject = single ? `${single[1]}${single[3] ? " — " + single[3] : ""}` : `Annual return — ${rows[0][3] || "current year"}`;
  const dues = rows.map((r) => r[4]).filter(Boolean).sort();
  return `${govLetterHead(single)}
    <p><b>Re: ${esc(subject)} — ${esc(DATA.cpa.name)}${DATA.cpa.reg ? ` (${esc(DATA.cpa.reg)})` : ""}</b></p>
    <p>Dear Registrar,</p>
    <p>${esc(DATA.cpa.name)} hereby submits ${single ? `its <b>${esc(single[1])}</b>${single[3] ? ` for <b>${esc(single[3])}</b>` : ""}` : `its <b>annual return</b>${rows[0][3] ? ` for <b>${esc(rows[0][3])}</b>` : ""}`},
      in terms of the Communal Property Associations Act, 1996 (Act 28 of 1996), as amended, and its regulations.${dues.length ? ` The return falls due on ${esc(fmtDay(dues[0]))}.` : ""}</p>
    <h2>Enclosures</h2>${govEnclosureTable(rows)}
    <p>Kindly acknowledge receipt and quote your reference number in future correspondence.</p>
    <p>Yours faithfully,</p>
    <table class="sig"><tr><th>Chairperson — signature</th><th>Secretary — signature</th><th>Date</th></tr><tr><td>${sigCell("chair")}&nbsp;</td><td>${sigCell("secretary")}&nbsp;</td><td>${esc(fmtDay(isoDay(new Date())))}</td></tr></table>
    <p class="note">Department reference no.: ________________________</p>`;
}
function govDownloadPack(rows, filename) {
  const html = permitDocShell("Submission to the Department", `${DATA.cpa.name}${DATA.cpa.reg ? " · " + DATA.cpa.reg : ""}`, govPackBody(rows), "Prepared with CPA360™ from the association's own records. Confirm prescribed forms and requirements with the CPA Office.");
  downloadFile(filename, html, "application/msword");
}
const govSafe = (s) => String(s || "").replace(/[^\w\- ]+/g, "_");
function govPrepare(i) {
  const r = DATA.governance.reports[i];
  govDownloadPack([r], `Dept-submission-${govSafe(r[1])}${r[3] ? "-" + govSafe(r[3]) : ""}.doc`);
  if (r[5] === "Not Started") r[5] = "In Preparation";
  govLog(r, "Submission pack (cover letter & enclosure schedule) generated");
  commit("gov_reports");
}
function govAnnualPack() {
  const annual = (DATA.governance.reports || []).filter((r) => govType(r)?.annual);
  if (!annual.length) { toast("Generate this year's returns first.", true); return; }
  const period = [...annual].sort((a, b) => String(b[4]).localeCompare(String(a[4])))[0][3];
  const rows = annual.filter((r) => r[3] === period);
  govDownloadPack(rows, `Annual-return-pack-${govSafe(period || "current")}.doc`);
  rows.forEach((r) => { if (r[5] === "Not Started") r[5] = "In Preparation"; govLog(r, "Included in the compiled annual return pack"); });
  commit("gov_reports");
}
function govSubject(r) {
  return `${DATA.cpa.name}${DATA.cpa.reg ? ` (${DATA.cpa.reg})` : ""} — ${r ? r[1] + (r[3] ? " — " + r[3] : "") : "Enquiry"}`;
}
function govEmailBody(r) {
  const t = r && govType(r);
  const lines = ["Dear Registrar of Communal Property Associations,", ""];
  if (r) {
    lines.push(`Please find attached the ${r[1]}${r[3] ? " for " + r[3] : ""} of ${DATA.cpa.name}${DATA.cpa.reg ? " (" + DATA.cpa.reg + ")" : ""}, submitted in terms of the Communal Property Associations Act, 1996 (Act 28 of 1996), as amended.`);
    if (t) { lines.push("", "Enclosures:"); t.enclosures.forEach((e, k) => lines.push(`${k + 1}. ${e}`)); }
    lines.push("", "Kindly acknowledge receipt and quote your reference number in future correspondence.");
  } else {
    lines.push(`We write on behalf of ${DATA.cpa.name}${DATA.cpa.reg ? " (" + DATA.cpa.reg + ")" : ""} regarding: `);
  }
  lines.push("", "Yours faithfully,", "", "Chairperson / Secretary", DATA.cpa.name + (DATA.cpa.reg ? " | " + DATA.cpa.reg : ""), DATA.cpa.region || "");
  return lines.join("\r\n");
}
function govEmailModal(i) {
  const r = i == null ? null : DATA.governance.reports[i];
  const contacts = (DATA.governance.contacts || []).filter((c) => c[2]);
  const to0 = (r && r[9]) || (contacts[0] && contacts[0][2]) || "";
  const { scrim, close } = govModal("Email the Department" + (r ? " — " + r[1] : ""), `
    <p class="hint" style="margin:0 0 10px;">Opens a ready-written e-mail in your own e-mail app (nothing is sent from here). Attach the downloaded pack and any proof documents, then send.</p>
    <div class="field"><label for="ge-to">To</label><input id="ge-to" type="text" list="ge-dl" value="${esc(to0)}" placeholder="Registrar / CPA Office e-mail"><datalist id="ge-dl">${contacts.map((c) => `<option value="${esc(c[2])}">${esc(c[0])}</option>`).join("")}</datalist></div>
    <div class="field"><label for="ge-cc">Cc (optional)</label><input id="ge-cc" type="text" placeholder="e.g. your provincial CPA office"></div>
    <div class="field"><label for="ge-sub">Subject</label><input id="ge-sub" type="text" value="${esc(govSubject(r))}"></div>
    <div class="field"><label for="ge-body">Message</label><textarea id="ge-body" rows="11">${esc(govEmailBody(r))}</textarea></div>
    ${contacts.length ? "" : `<p class="hint">No department contact saved yet — add the Registrar / provincial office e-mail under <b>Contacts</b> (find it at <a href="${GOV_DEPT_SITE}" target="_blank" rel="noopener">dlrrd.gov.za</a>).</p>`}`,
    `<button class="btn" data-act="close" type="button">Close</button>
     ${r ? '<button class="btn" data-ge="pack" type="button">Download pack (.doc)</button>' : ""}
     <button class="btn" data-ge="copy" type="button">Copy e-mail text</button>
     <button class="btn primary" data-ge="open" type="button">Open in my e-mail app</button>
     ${r ? '<button class="btn good" data-ge="sent" type="button">I\'ve sent it — mark Submitted</button>' : ""}`, 640);
  const v = (id) => scrim.querySelector("#" + id).value;
  scrim.querySelector('[data-ge="open"]').onclick = () => {
    openMailto(v("ge-to").trim(), v("ge-sub"), v("ge-body"), v("ge-cc").trim());
    if (r) { if (v("ge-to").trim()) r[9] = v("ge-to").trim(); if (r[5] === "Not Started") r[5] = "In Preparation"; govLog(r, `E-mail drafted to ${v("ge-to").trim() || "(no address)"}`); commit("gov_reports"); }
  };
  scrim.querySelector('[data-ge="copy"]').onclick = async () => toast((await copyText(`Subject: ${v("ge-sub")}\r\n\r\n${v("ge-body")}`)) ? "E-mail text copied." : "Couldn't copy — select the text and copy it manually.", false);
  const pk = scrim.querySelector('[data-ge="pack"]');
  if (pk) pk.onclick = () => govDownloadPack([r], `Dept-submission-${govSafe(r[1])}${r[3] ? "-" + govSafe(r[3]) : ""}.doc`);
  const sent = scrim.querySelector('[data-ge="sent"]');
  if (sent) sent.onclick = () => {
    r[5] = "Submitted"; r[6] = isoDay(new Date()); r[7] = "Email"; if (v("ge-to").trim()) r[9] = v("ge-to").trim();
    govLog(r, `Submitted by e-mail to ${r[9] || "the Department"}`);
    commit("gov_reports"); close(); toast("Marked as submitted — add the Department's reference when it replies.");
  };
}
function govAgenda(r) {
  const who = `${DATA.cpa.name}${DATA.cpa.reg ? " (" + DATA.cpa.reg + ")" : ""}`;
  return (r
    ? [`Purpose: discuss the ${r[1]}${r[3] ? " (" + r[3] + ")" : ""} for ${who}.`, "", "1. Introductions and purpose", `2. Status of the return${r[4] ? " (due " + fmtDay(r[4]) + ")" : ""}`, "3. Documents submitted and outstanding", "4. The Department's queries and requirements", "5. Way forward and dates"]
    : [`Purpose: engage the CPA Office on compliance matters for ${who}.`, "", "1. Introductions", "2. Compliance status and upcoming returns", "3. Queries and support needed", "4. Way forward and dates"]).join("\n");
}
function govMeetModal(i) {
  const r = i == null ? null : DATA.governance.reports[i];
  const emails = [...new Set([r && r[9], ...(DATA.governance.contacts || []).map((c) => c[2])].filter(Boolean))];
  const [sd, st] = r && r[11] ? String(r[11]).split("T") : ["", ""];
  const { scrim, close } = govModal("Collaborate with the Department" + (r ? " — " + r[1] : ""), `
    <p class="hint" style="margin:0 0 10px;">Propose a meeting and create it on Teams, Zoom or Google Meet in one click — the invite opens pre-filled (nothing is created until you confirm it there). Paste the join link back here to keep it with the report.</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">
      <div class="field" style="flex:1 1 170px;"><label for="gm-plat">Platform</label><select id="gm-plat">${GOV_PLATFORMS.map((p) => `<option${p === ((r && r[10]) || GOV_PLATFORMS[0]) ? " selected" : ""}>${p}</option>`).join("")}</select></div>
      <div class="field" style="flex:1 1 140px;"><label for="gm-date">Date</label><input id="gm-date" type="date" value="${esc(sd)}"></div>
      <div class="field" style="flex:1 1 110px;"><label for="gm-time">Time</label><input id="gm-time" type="time" value="${esc(st || "10:00")}"></div>
      <div class="field" style="flex:1 1 110px;"><label for="gm-dur">Length</label><select id="gm-dur">${[30, 45, 60, 90].map((m) => `<option value="${m}"${m === 60 ? " selected" : ""}>${m} min</option>`).join("")}</select></div>
    </div>
    <div class="field"><label for="gm-att">Invite (department e-mails, comma-separated)</label><input id="gm-att" type="text" value="${esc(emails.join(", "))}"></div>
    <div class="field"><label for="gm-agenda">Agenda</label><textarea id="gm-agenda" rows="7">${esc(govAgenda(r))}</textarea></div>
    <div class="field"><label for="gm-url">Meeting link (paste after creating it)</label><input id="gm-url" type="url" value="${esc((r && r[12]) || "")}" placeholder="https://…"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button class="btn primary" data-gm="create" type="button"></button>
      <button class="btn" data-gm="meetnew" type="button">New Google Meet link</button>
      <button class="btn" data-gm="mail" type="button">Email the invitation</button>
      <button class="btn" data-gm="ics" type="button">Add to calendar (.ics)</button>
      <button class="btn" data-gm="join" type="button">Join</button>
    </div>
    <p class="hint" id="gm-hint" style="margin-top:8px;"></p>`,
    `<button class="btn" data-act="close" type="button">Close</button>${r ? '<button class="btn primary" data-gm="save" type="button">Save to this report</button>' : ""}`, 680);
  const $q = (s) => scrim.querySelector(s);
  const v = (id) => $q("#" + id).value.trim();
  const sync = () => {
    const p = v("gm-plat");
    $q('[data-gm="create"]').textContent = p === "Google Meet" ? "Schedule in Google Calendar" : `Create in ${p}`;
    $q('[data-gm="meetnew"]').hidden = p !== "Google Meet";
    $q('[data-gm="join"]').hidden = !v("gm-url");
    $q("#gm-hint").textContent = p === "Zoom" ? "Zoom can't pre-fill an invite — the agenda is copied to your clipboard so you can paste it into the description."
      : p === "Google Meet" ? "In Google Calendar choose \u201CAdd Google Meet video conferencing\u201D (or use \u201CNew Google Meet link\u201D for an instant link), then paste the link above."
      : "Teams opens its scheduling form with the title, time, invitees and agenda filled in.";
  };
  scrim.querySelector("#gm-plat").onchange = sync;
  scrim.querySelector("#gm-url").oninput = sync;
  sync();
  const times = () => {
    if (!v("gm-date") || !v("gm-time")) { toast("Pick a date and time first.", true); return null; }
    const s = new Date(`${v("gm-date")}T${v("gm-time")}`);
    return { s, e: new Date(s.getTime() + (+v("gm-dur") || 60) * 60000) };
  };
  const subject = () => `${r ? r[1] : "Compliance"} — ${DATA.cpa.name} / CPA Office`;
  const when = (t) => t.s.toLocaleString("en-ZA", { dateStyle: "full", timeStyle: "short" });
  const logMeet = (what) => { if (r) { r[10] = v("gm-plat"); if (v("gm-date")) r[11] = `${v("gm-date")}T${v("gm-time")}`; r[12] = v("gm-url"); if (v("gm-att")) r[9] = r[9] || v("gm-att").split(",")[0].trim(); govLog(r, what); commit("gov_reports"); } };
  $q('[data-gm="create"]').onclick = async () => {
    const t = times(); if (!t) return;
    const p = v("gm-plat"), enc = encodeURIComponent, att = v("gm-att").replace(/\s+/g, "");
    let url;
    if (p === "Microsoft Teams") url = `https://teams.microsoft.com/l/meeting/new?subject=${enc(subject())}&attendees=${enc(att)}&startTime=${enc(isoOffset(t.s))}&endTime=${enc(isoOffset(t.e))}&content=${enc(v("gm-agenda"))}`;
    else if (p === "Google Meet") url = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${enc(subject())}&details=${enc(v("gm-agenda"))}&dates=${utcStamp(t.s)}/${utcStamp(t.e)}&add=${enc(att)}`;
    else { await copyText(v("gm-agenda")); url = "https://zoom.us/meeting/schedule"; toast("Agenda copied — paste it into the Zoom description."); }
    window.open(url, "_blank", "noopener");
  };
  $q('[data-gm="meetnew"]').onclick = () => window.open("https://meet.google.com/new", "_blank", "noopener");
  $q('[data-gm="join"]').onclick = () => { if (v("gm-url")) window.open(v("gm-url"), "_blank", "noopener"); };
  $q('[data-gm="mail"]').onclick = () => {
    const t = times(); if (!t) return;
    const body = ["Dear Registrar / CPA Office,", "", `We would like to meet to discuss${r ? ` the ${r[1]}${r[3] ? " (" + r[3] + ")" : ""}` : " our CPA's compliance"}.`, "",
      `Proposed: ${when(t)} (${v("gm-dur")} min)`, `Platform: ${v("gm-plat")}`, v("gm-url") ? `Join link: ${v("gm-url")}` : "Join link: to follow", "", "Agenda:", v("gm-agenda"), "",
      "Please let us know if the time suits, or propose another.", "", "Kind regards,", `${DATA.cpa.name}${DATA.cpa.reg ? " | " + DATA.cpa.reg : ""}`].join("\r\n");
    openMailto(v("gm-att").split(",")[0].trim(), `Meeting request — ${subject()}`, body, v("gm-att").split(",").slice(1).join(",").trim());
    logMeet(`Meeting requested by e-mail (${v("gm-plat")}, ${when(t)})`);
  };
  $q('[data-gm="ics"]').onclick = () => {
    const t = times(); if (!t) return;
    const ics = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CPA360//Government Reports//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
      `UID:${crypto.randomUUID ? crypto.randomUUID() : Date.now()}@cpa360`, `DTSTAMP:${utcStamp(new Date())}`, `DTSTART:${utcStamp(t.s)}`, `DTEND:${utcStamp(t.e)}`,
      `SUMMARY:${ics(subject())}`, `DESCRIPTION:${ics(v("gm-agenda") + (v("gm-url") ? "\n\nJoin: " + v("gm-url") : ""))}`, `LOCATION:${ics(v("gm-url") || v("gm-plat"))}`,
      ...(v("gm-url") ? [`URL:${v("gm-url")}`] : []),
      ...v("gm-att").split(",").map((a) => a.trim()).filter(Boolean).map((a) => `ATTENDEE;CN=${ics(a)};RSVP=TRUE:mailto:${a}`),
      "END:VEVENT", "END:VCALENDAR"];
    downloadFile(`Meeting-${govSafe(r ? r[1] : "Department")}.ics`, lines.join("\r\n"), "text/calendar");
  };
  const sv = $q('[data-gm="save"]');
  if (sv) sv.onclick = () => { logMeet(`Meeting details saved (${v("gm-plat")}${v("gm-date") ? ", " + v("gm-date") + " " + v("gm-time") : ""}${v("gm-url") ? ", link stored" : ""})`); close(); toast("Meeting saved to this report."); };
}
function govDetailModal(i) {
  const r = DATA.governance.reports[i];
  const t = govType(r), rd = govReadiness(r), eff = govEff(r);
  const act = (Array.isArray(r[13]) ? r[13] : []).slice().reverse();
  const pct = rd ? Math.round(rd.ratio * 100) : null;
  const { scrim } = govModal(r[1], `
    <p style="margin:0 0 8px;">${pill(esc(r[2]), "neutral")} ${statusPill(eff)} ${r[3] ? `<span class="mono">${esc(r[3])}</span>` : ""} ${r[4] ? `<span class="mono" style="margin-left:6px;">due ${esc(fmtDay(r[4]))}</span>` : ""}</p>
    ${t ? `<p class="hint" style="margin:0 0 12px;"><b>Basis:</b> ${esc(t.basis)}</p>` : ""}
    ${rd ? `<div class="field"><label>Readiness — ${pct}%</label><div class="bar-track"><div class="bar-fill ${healthTone(pct)}" style="width:${Math.max(3, pct)}%"></div></div>
      ${rd.gaps.length ? `<ul style="margin:8px 0 0 18px;font-size:12.5px;color:var(--ink-2);">${rd.gaps.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : `<p class="hint" style="margin-top:6px;">Everything the register can check is in place.</p>`}
      ${rd.note ? `<p class="hint" style="margin-top:6px;">${esc(rd.note)}</p>` : ""}</div>` : ""}
    ${t ? `<div class="field"><label>What goes in the pack</label><ul style="margin:4px 0 0 18px;font-size:12.5px;color:var(--ink-2);">${t.enclosures.map((e) => `<li>${esc(e)}</li>`).join("")}</ul></div>` : ""}
    ${r[12] ? `<div class="field"><label>Meeting</label><div class="hint">${esc(r[10] || "Meeting")}${r[11] ? " · " + esc(String(r[11]).replace("T", " ")) : ""} — <a href="${esc(r[12])}" target="_blank" rel="noopener">Join</a></div></div>` : ""}
    ${r[8] ? `<div class="field"><label>Department reference</label><div class="mono">${esc(r[8])}</div></div>` : ""}
    <div class="field"><label>Activity log (proof of what was done, and when)</label>
      ${act.length ? `<ul style="margin:4px 0 0 18px;font-size:12.5px;color:var(--ink-2);">${act.map((a) => `<li><span class="mono">${esc(new Date(a.at).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" }))}</span> — ${esc(a.what)}</li>`).join("")}</ul>` : `<p class="hint">Nothing logged yet.</p>`}</div>`, undefined, 620);
  return scrim;
}
function govUpdate(i) {
  const r = DATA.governance.reports[i];
  openModal("Update — " + r[1], [
    { key: "status", label: "Status", type: "select", options: GOV_REPORT_STATUSES, value: r[5] },
    { key: "on", label: "Submitted on", type: "date", value: r[6] },
    { key: "via", label: "Submitted via", type: "select", options: ["", ...GOV_REPORT_VIA], value: r[7] },
    { key: "ref", label: "Department reference no. (from their acknowledgement)", type: "text", value: r[8] },
    { key: "email", label: "Department e-mail used", type: "text", value: r[9] },
    { key: "due", label: "Due date", type: "date", value: r[4] },
    { key: "notes", label: "Notes", type: "textarea", value: r[14] },
  ], (o) => {
    const changed = o.status !== r[5];
    r[5] = o.status; r[6] = o.on || (GOV_DONE.includes(o.status) && !r[6] ? isoDay(new Date()) : o.on); r[7] = o.via; r[8] = o.ref; r[9] = o.email; r[4] = o.due; r[14] = o.notes;
    if (changed) govLog(r, `Status set to ${o.status}${o.ref ? " (ref " + o.ref + ")" : ""}`);
    commit("gov_reports");
  });
}
function govGenerate() {
  const agm = latestAgm();
  const afs = [...(DATA.finProc?.afs || [])].sort((a, b) => String(b[0]).localeCompare(String(a[0])))[0];
  openModal("Generate this year's returns", [
    { key: "i", label: "How it works", type: "info", value: "Creates the five annual returns the Department expects after each AGM, due two months after the AGM. Existing ones for the same period are left alone." },
    { key: "agm", label: "AGM date (held or planned)", type: "date", value: agm ? agm[1] : "" },
    { key: "period", label: "Reporting period / financial year", type: "text", value: afs ? "FY " + afs[0] : "" },
  ], (o) => {
    if (!o.period) { toast("Enter the reporting period, e.g. FY 2025/26.", true); return false; }
    const due = o.agm ? addMonthsISO(o.agm, 2) : "";
    const reports = DATA.governance.reports ||= [];
    let n = 0;
    GOV_REPORT_TYPES.filter((t) => t.annual).forEach((t) => {
      if (reports.some((r) => r[0] === t.type && r[3] === o.period)) return;
      const row = [t.type, t.title, t.category, o.period, due, "Not Started", "", "", "", "", "", "", "", [], ""];
      govLog(row, `Generated for ${o.period}${due ? ", due " + fmtDay(due) : ""}`);
      reports.push(row); n++;
    });
    toast(n ? `${n} return${n > 1 ? "s" : ""} added.` : "Those returns already exist for this period.");
    if (n) commit("gov_reports");
  });
}
function govReportsEditor() {
  return {
    title: "Government reports", arr: DATA.governance.reports, section: "gov_reports",
    rowLabel: (r) => `${r[1] || "—"}${r[3] ? " — " + r[3] : ""}`,
    blank: () => ["custom", "", "Statutory", "", "", "Not Started", "", "", "", "", "", "", "", [], ""],
    fields: (r) => [
      { key: "kind", label: "Report type", type: "select", options: [...GOV_REPORT_TYPES.map((t) => t.title), "Other (custom)"], value: (govType(r) || {}).title || "Other (custom)" },
      { key: "title", label: "Title", type: "text", value: r[1], required: true },
      { key: "cat", label: "Category", type: "select", options: GOV_REPORT_CATS, value: r[2] },
      { key: "period", label: "Period", type: "text", value: r[3] },
      { key: "due", label: "Due date", type: "date", value: r[4] },
      { key: "status", label: "Status", type: "select", options: GOV_REPORT_STATUSES, value: r[5] },
      { key: "email", label: "Department e-mail", type: "text", value: r[9] },
      { key: "notes", label: "Notes", type: "textarea", value: r[14] },
    ],
    write: (r, o) => {
      const t = GOV_REPORT_TYPES.find((x) => x.title === o.kind);
      r[0] = t ? t.type : "custom"; r[1] = o.title; r[2] = o.cat; r[3] = o.period; r[4] = o.due; r[5] = o.status; r[9] = o.email; r[14] = o.notes;
      if (!Array.isArray(r[13])) r[13] = [];
    },
  };
}
function govContactsEditor() {
  return {
    title: "Department contacts", arr: (DATA.governance.contacts ||= []), section: "gov_contacts",
    rowLabel: (r) => `${r[0] || "—"}${r[2] ? " — " + r[2] : ""}`,
    blank: () => ["", "", "", "", ""],
    fields: (r) => [
      { key: "name", label: "Name / office", type: "text", value: r[0], required: true },
      { key: "office", label: "Role / province", type: "text", value: r[1] },
      { key: "email", label: "E-mail", type: "text", value: r[2] },
      { key: "phone", label: "Phone", type: "text", value: r[3] },
      { key: "notes", label: "Notes", type: "textarea", value: r[4] },
    ],
    write: (r, o) => { r[0] = o.name; r[1] = o.office; r[2] = o.email; r[3] = o.phone; r[4] = o.notes; },
  };
}
function renderGovReports(host) {
  DATA.governance.reports ||= [];
  DATA.governance.contacts ||= [];
  const all = DATA.governance.reports, contacts = DATA.governance.contacts;
  const today = new Date();
  const done = all.filter((r) => GOV_DONE.includes(r[5])).length;
  const overdue = all.filter((r) => govEff(r) === "Overdue").length;
  const next = all.filter((r) => !GOV_DONE.includes(r[5]) && r[4] && new Date(r[4] + "T23:59:59") >= today).sort((a, b) => String(a[4]).localeCompare(String(b[4])))[0];
  const nextDays = next ? Math.ceil((new Date(next[4] + "T23:59:59") - today) / 86400000) : null;
  host.innerHTML = `
    <div class="card" style="margin-bottom:16px;">
      <div class="card-head"><div><h3>Department desk</h3>
        <span class="hint">${esc(GOV_DEPT)} — CPA Office (Registrar of Communal Property Associations). Under the CPA Act regulations your annual return goes to the Department within two months of the AGM. Guidance only, not legal advice — confirm prescribed forms with the CPA Office.</span></div>
        <span style="display:flex;gap:6px;flex-wrap:wrap;">
          ${CAN_EDIT ? '<button class="btn" data-gr-mail type="button">Email the department</button><button class="btn" data-gr-meet type="button">Collaborate</button>' : ""}
          <button class="btn" data-gr-contacts type="button">Contacts (${contacts.length})</button>
        </span></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;">
        ${contacts.length ? contacts.map((c) => `<div class="pill neutral" style="padding:6px 10px;"><b>${esc(c[0])}</b>${c[1] ? " · " + esc(c[1]) : ""}${c[2] ? ` · <a href="mailto:${esc(c[2])}">${esc(c[2])}</a>` : ""}${c[3] ? " · " + esc(c[3]) : ""}</div>`).join("")
          : `<span class="hint">No department contact saved yet. Add the Registrar / provincial CPA office from <a href="${GOV_DEPT_SITE}" target="_blank" rel="noopener">dlrrd.gov.za</a> so the e-mail and meeting buttons know who to address.</span>`}
      </div>
    </div>
    <div id="gr-reg"></div>`;
  const reg = host.querySelector("#gr-reg");
  mountRegister(reg, {
    title: "Government reports & returns", hint: "Every report the Department expects from this CPA — prepared, sent, discussed and acknowledged, with proof.",
    stats: () => [
      statTile("Returns tracked", all.length, `${all.filter((r) => govType(r)?.annual).length} annual · ${all.filter((r) => !govType(r)?.annual).length} event / programme`, ""),
      statTile("Filed", `${done} / ${all.length}`, "Submitted or acknowledged", all.length && done === all.length ? "good" : ""),
      statTile("Overdue", overdue, "Past the due date", overdue ? "critical" : "good"),
      statTile("Next due", next ? fmtDay(next[4]) : "—", next ? `${next[1]} · in ${nextDays} day${nextDays === 1 ? "" : "s"}` : "Nothing scheduled", next && nextDays <= 30 ? "warning" : ""),
    ],
    columns: [{ label: "Report" }, { label: "Category" }, { label: "Due" }, { label: "Readiness" }, { label: "Status" }, { label: "Proof" }, { label: "Actions" }],
    rows: () => [...all].sort((a, b) => (GOV_DONE.includes(a[5]) - GOV_DONE.includes(b[5])) || String(a[4] || "9999").localeCompare(String(b[4] || "9999"))),
    empty: "No reports tracked yet — use \u201CGenerate this year's returns\u201D.",
    extraTools: ['<button class="btn" data-gr-gen type="button">Generate this year\'s returns</button>', '<button class="btn" data-gr-annual type="button">Compile annual pack</button>'],
    cell: (r) => {
      const i = all.indexOf(r), eff = govEff(r), rd = govReadiness(r), pct = rd ? Math.round(rd.ratio * 100) : null;
      const late = eff === "Overdue";
      return [
        `<button type="button" class="linkbtn" data-gr-open="${i}" style="font-weight:600;text-align:left;">${esc(r[1])}</button>${r[3] ? `<div class="hint">${esc(r[3])}</div>` : ""}`,
        `<span class="pill neutral">${esc(r[2])}</span>`,
        `<span class="mono" style="${late ? "color:var(--status-critical);font-weight:700;" : ""}">${esc(fmtDay(r[4]) || "—")}</span>`,
        GOV_DONE.includes(r[5]) ? '<span class="hint">Filed</span>' : rd
          ? `<div class="bar-track" title="${esc(rd.gaps.join("; "))}"><div class="bar-fill ${healthTone(pct)}" style="width:${Math.max(3, pct)}%"></div></div><span class="hint">${pct}%${rd.gaps[0] ? " · " + esc(rd.gaps[0]) : ""}</span>`
          : '<span class="hint">Event-driven</span>',
        statusPill(eff),
        docChip("gov_report", r._id, "Proof of submission / acknowledgement"),
        CAN_EDIT ? `<span style="display:flex;flex-wrap:wrap;gap:4px;"><button class="btn small" data-gr-prep="${i}" type="button">Pack</button><button class="btn small" data-gr-mail="${i}" type="button">Email</button><button class="btn small" data-gr-meet="${i}" type="button">Meet</button><button class="btn small" data-gr-upd="${i}" type="button">Update</button></span>` : "",
      ];
    },
    manage: () => listEditor(govReportsEditor()),
    afterRender: (h) => {
      h.querySelectorAll("[data-gr-open]").forEach((b) => (b.onclick = () => govDetailModal(+b.dataset.grOpen)));
      h.querySelectorAll("[data-gr-prep]").forEach((b) => (b.onclick = () => govPrepare(+b.dataset.grPrep)));
      h.querySelectorAll("button[data-gr-mail]").forEach((b) => (b.onclick = () => govEmailModal(+b.dataset.grMail)));
      h.querySelectorAll("button[data-gr-meet]").forEach((b) => (b.onclick = () => govMeetModal(+b.dataset.grMeet)));
      h.querySelectorAll("[data-gr-upd]").forEach((b) => (b.onclick = () => govUpdate(+b.dataset.grUpd)));
      const g = h.querySelector("[data-gr-gen]"); if (g) g.onclick = govGenerate;
      const a = h.querySelector("[data-gr-annual]"); if (a) a.onclick = govAnnualPack;
      h.querySelectorAll("[data-doc-chip]").forEach((b) => (b.onclick = () => {
        const sep = b.dataset.docChip.indexOf("::");
        const r = all.find((x) => String(x._id) === b.dataset.docChip.slice(sep + 2));
        if (r) attachmentsModal("gov_report", r._id, `Proof — ${r[1]}${r[3] ? " " + r[3] : ""}`, {
          accept: "application/pdf,.pdf,.doc,.docx,image/*", label: "Upload (PDF, Word or photo)",
          match: /\.(pdf|docx?|jpe?g|png|heic|webp)$|^(application\/(pdf|msword|vnd\.openxmlformats)|image\/)/i, matchMsg: "Please choose a PDF, Word file or image.",
        });
      }));
    },
  });
  const dm = host.querySelector(".card [data-gr-mail]"), dc = host.querySelector(".card [data-gr-meet]"), dk = host.querySelector("[data-gr-contacts]");
  if (dm) dm.onclick = () => govEmailModal(null);
  if (dc) dc.onclick = () => govMeetModal(null);
  if (dk) dk.onclick = () => listEditor(govContactsEditor());
}

function renderActions() {
  const items = DATA.actions;
  const counts = {};
  items.forEach((i) => (counts[i[5]] = (counts[i[5]] || 0) + 1));
  $("actions-stats").innerHTML = [
    statTile("Open Actions", items.length - (counts.Completed || 0), "Across all toolkits", ""),
    statTile("Overdue", counts.Overdue || 0, "Needs immediate attention", counts.Overdue ? "critical" : "good"),
    statTile("In Progress", counts["In Progress"] || 0, "Currently being worked", "warning"),
    statTile("Completed", counts.Completed || 0, "This cycle", "good"),
  ].join("");

  const filters = ["All", "Overdue", "In Progress", "Not Started", "Completed"];
  const filterRow = $("actions-filters");
  filterRow.innerHTML = filters.map((f) => `<button type="button" data-f="${f}" class="${f === actionsFilter ? "active" : ""}">${f}</button>`).join("");
  filterRow.querySelectorAll("button").forEach((b) => (b.onclick = () => { actionsFilter = b.dataset.f; renderActions(); }));

  const rows = items.filter((i) => actionsFilter === "All" || i[5] === actionsFilter);
  const tbody = $("actions-body");
  tbody.innerHTML = rows.length ? rows.map((row) => {
    const [ref, cat, action, owner, due, status] = row;
    const nDocs = docCount("action", row._id);
    return `
    <tr>
      <td class="mono" style="color:var(--ink-muted);white-space:nowrap;">${esc(ref)}</td>
      <td>${esc(cat)}</td>
      <td style="min-width:220px;">${esc(action)}</td>
      <td>${esc(owner) || "—"}</td>
      <td class="mono" style="white-space:nowrap;">${esc(due) || "—"}</td>
      <td><select class="inline-select" data-ref="${esc(ref)}" aria-label="Status for ${esc(ref)}">${
        ACTION_STATUSES.map((s) => `<option${s === status ? " selected" : ""}>${s}</option>`).join("")}</select></td>
      <td><div class="row-actions">
        <button type="button" data-clip="${esc(ref)}" title="Evidence (${nDocs})" aria-label="Attachments for ${esc(ref)}"
          style="${nDocs ? "color:var(--brand);" : ""}">${CLIP}${nDocs ? `<span style="font-size:10px;font-weight:700;margin-left:1px;">${nDocs}</span>` : ""}</button>
        <button type="button" data-edit="${esc(ref)}" title="Edit" aria-label="Edit action ${esc(ref)}">${PENCIL}</button>
        <button type="button" data-del="${esc(ref)}" title="Delete" aria-label="Delete action ${esc(ref)}">${TRASH}</button>
      </div></td>
    </tr>`;
  }).join("") : emptyRow(7, actionsFilter === "All" ? "No actions yet — add the first one." : "No actions with this status.");

  tbody.querySelectorAll("select[data-ref]").forEach((s) => {
    const before = s.value;
    s.onchange = () => {
      const a = DATA.actions.find((x) => x[0] === s.dataset.ref);
      if (!a) return;
      if (s.value === "Completed" && docCount("action", a._id) === 0) {
        toast("Attach a document (the paperclip) before marking an action Completed.", true);
        s.value = before;
        return;
      }
      a[5] = s.value;
      commit("actions");
    };
  });
  tbody.querySelectorAll("[data-clip]").forEach((b) => (b.onclick = () => {
    const a = DATA.actions.find((x) => x[0] === b.dataset.clip);
    attachmentsModal("action", a._id, "Evidence — " + (a[0] || a[2].slice(0, 40)));
  }));
  tbody.querySelectorAll("[data-edit]").forEach((b) => (b.onclick = () => editAction(b.dataset.edit)));
  tbody.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => deleteAction(b.dataset.del)));
}

const MF_BLURB = {
  Governance: "Constitution, registration, EXCO, minutes, resolutions, the DoA matrix.",
  Beneficiaries: "The Master Beneficiary Register, verification evidence, household and succession records.",
  Land: "Title deeds, the SG diagram, the land audit, allocation and lease agreements.",
  Assets: "The asset register, infrastructure records, valuations and maintenance logs.",
  Finance: "Budgets, cashbooks, bank statements, annual financial statements and audit reports.",
  HR: "Employment contracts, payroll, policies, the organogram.",
  Projects: "Business cases, funding agreements, progress and completion reports.",
  Productivity: "Production plans and records, enterprise agreements, water-use licences.",
  Commercial: "Market agreements, offtake contracts, partnership MOUs, revenue records.",
  Compliance: "Statutory returns, regulatory permits, DALRRD reports, the policy framework.",
  Performance: "Institutional assessments, the CPA360 scorecard, M&E and board packs.",
};
function renderMasterFile() {
  const mf = DATA.masterFile;
  const avg = mf.length ? Math.round(mf.reduce((s, r) => s + (+r[3] || 0), 0) / mf.length) : 0;
  const complete = mf.filter((r) => r[3] >= 90).length;
  const totalFiles = Object.values((DATA._docCounts || {}).masterfile || {}).reduce((s, n) => s + n, 0)
    + (((DATA._docCounts || {}).general || {})._ || 0);
  $("masterfile-stats").innerHTML = [
    statTile("Categories", mf.length, "The CPA360™ Master File structure", ""),
    statTile("Overall Completeness", avg + "%", "Average across categories", avg >= 70 ? "good" : avg >= 40 ? "warning" : "critical"),
    statTile("Categories Complete", complete + " / " + mf.length, "≥ 90% complete", complete === mf.length ? "good" : ""),
    statTile("Documents Filed", totalFiles, "Across all categories", ""),
  ].join("");
  $("masterfile-grid").innerHTML = mf.length ? mf.map((row) => {
    const [no, name, , pct] = row;
    const tone = pct >= 90 ? "good" : pct >= 50 ? "warning" : "critical";
    const status = pct >= 90 ? "Complete" : pct >= 40 ? "In Progress" : "Not Started";
    const nf = docCount("masterfile", row._id);
    return `<div class="doc-card">
      <div class="top"><span class="sec">${esc(no)}</span>${statusPill(status)}</div>
      <div class="title">${esc(name)}</div>
      <div class="count" style="min-height:32px;">${esc(MF_BLURB[name] || "")}</div>
      <div class="progress"><span style="width:${Math.max(0, Math.min(100, +pct || 0))}%; background:var(--status-${tone});"></span></div>
      <div class="hint" style="margin-top:4px;">${pct}% complete · ${nf} file${nf === 1 ? "" : "s"}</div>
      <button class="btn ${CAN_EDIT ? "" : "view-ok"}" type="button" data-mf-files="${esc(row._id || "")}" style="margin-top:8px;padding:4px 10px;font-size:11px;">
        Open files</button>
    </div>`;
  }).join("") : `<p class="muted">No master-file categories — reload the page.</p>`;
  $("masterfile-grid").querySelectorAll("[data-mf-files]").forEach((b) => (b.onclick = () => {
    const r = mf.find((x) => String(x._id) === b.dataset.mfFiles);
    if (r) attachmentsModal("masterfile", r._id, r[1] + " — Master File documents");
  }));
  const gb = $("mf-general-btn");
  if (gb) gb.textContent = "General documents" + ((((DATA._docCounts || {}).general || {})._ || 0) ? ` · ${((DATA._docCounts || {}).general || {})._}` : "");
}

/* ============ Gallery / Media ============
   A media item is just a `documents` row (section "gallery", ref_id null) —
   the storage/RLS model is identical to every other attachment in the app.
   What's bespoke here: kind detection (image/video/audio), an auto-organize
   pass that groups everything into month folders by "date taken" (EXIF for
   JPEGs, else the file's own last-modified date, else upload date), and an
   in-browser lightbox so files can be browsed without downloading. */
const MEDIA_EXT = {
  image: ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "svg"],
  video: ["mp4", "mov", "webm", "m4v", "avi", "mkv"],
  audio: ["mp3", "wav", "m4a", "aac", "ogg", "opus", "flac"],
};
function mediaKind(mime, name) {
  const m = (mime || "").toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  const ext = (name || "").split(".").pop().toLowerCase();
  for (const k of Object.keys(MEDIA_EXT)) if (MEDIA_EXT[k].includes(ext)) return k;
  return "other";
}
/* Best-effort EXIF "date taken" reader for JPEGs — reads just the first
   128KB (the EXIF block always sits at the very start of the file, long
   before pixel data), walks the JPEG marker chain to APP1, then the TIFF
   IFD0 → Exif SubIFD for tag 0x9003 (DateTimeOriginal). Any failure at any
   step returns null and the caller falls back to the file's own date —
   this is a nice-to-have, never something upload correctness depends on. */
async function readExifDate(file) {
  try {
    const buf = await file.slice(0, 131072).arrayBuffer();
    const view = new DataView(buf);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      if (view.getUint8(offset) !== 0xff) return null;
      const marker = view.getUint8(offset + 1);
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) { offset += 2; continue; }
      if (marker === 0xda) return null; // start of scan — image data follows, no more markers to scan
      if (offset + 4 > view.byteLength) return null;
      const segLen = view.getUint16(offset + 2);
      if (marker === 0xe1 && offset + 4 + 6 <= view.byteLength && view.getUint32(offset + 4) === 0x45786966) {
        const tiffStart = offset + 4 + 6;
        if (tiffStart + 8 > view.byteLength) return null;
        const little = view.getUint16(tiffStart) === 0x4949;
        const g16 = (o) => view.getUint16(o, little);
        const g32 = (o) => view.getUint32(o, little);
        const readIfd = (ifdOffset) => {
          if (ifdOffset + 2 > view.byteLength) return {};
          const count = g16(ifdOffset);
          const entries = {};
          for (let i = 0; i < count; i++) {
            const eo = ifdOffset + 2 + i * 12;
            if (eo + 12 > view.byteLength) break;
            entries[g16(eo)] = { numValues: g32(eo + 4), valueOffset: eo + 8 };
          }
          return entries;
        };
        const readAscii = (entry) => {
          let start = entry.valueOffset;
          const len = entry.numValues;
          if (len > 4) start = tiffStart + g32(entry.valueOffset);
          if (start + len > view.byteLength) return "";
          let s = "";
          for (let i = 0; i < len - 1; i++) s += String.fromCharCode(view.getUint8(start + i));
          return s;
        };
        const ifd0 = readIfd(tiffStart + g32(tiffStart + 4));
        let dateStr = "";
        if (ifd0[0x8769]) {
          const exifIfd = readIfd(tiffStart + g32(ifd0[0x8769].valueOffset));
          dateStr = (exifIfd[0x9003] && readAscii(exifIfd[0x9003])) || (exifIfd[0x9004] && readAscii(exifIfd[0x9004])) || "";
        }
        if (!dateStr && ifd0[0x0132]) dateStr = readAscii(ifd0[0x0132]);
        const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(dateStr);
        return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
      }
      offset += 2 + segLen;
    }
  } catch (e) { /* not a JPEG, truncated, or malformed — fall back below */ }
  return null;
}
async function fileTakenOn(file, kind) {
  if (kind === "image") {
    const exif = await readExifDate(file);
    if (exif) return exif;
  }
  if (file.lastModified) {
    const d = new Date(file.lastModified);
    if (!isNaN(d) && d.getFullYear() > 1990) return d.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}
function galleryMonthKey(doc) {
  const raw = doc.taken_on || (doc.uploaded_at || "").slice(0, 10);
  const d = raw ? new Date(raw + (raw.length === 10 ? "T00:00:00" : "")) : null;
  if (!d || isNaN(d)) return { label: "Undated", sort: "0000-00" };
  return { label: d.toLocaleDateString("en-ZA", { month: "long", year: "numeric" }), sort: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` };
}
let GALLERY = { docs: [], urls: new Map(), filter: "all" };
function galleryTileHtml(doc, i) {
  const kind = mediaKind(doc.mime, doc.name);
  const url = GALLERY.urls.get(doc.path);
  let thumb;
  if (kind === "image" && url) thumb = `<img src="${esc(url)}" loading="lazy" alt="">`;
  else if (kind === "video" && url) thumb = `<video src="${esc(url)}#t=0.5" preload="metadata" muted playsinline></video><span class="gallery-play">${PLAY_ICON}</span>`;
  else if (kind === "audio") thumb = `<span class="gallery-ic audio">${AUDIO_ICON}</span>`;
  else thumb = `<span class="gallery-ic">${FILE_ICON}</span>`;
  return `<button type="button" class="gallery-tile" data-gi="${i}" title="${esc(doc.name)}">
    <span class="gallery-thumb">${thumb}</span>
    <span class="gallery-name">${esc(doc.name)}</span>
  </button>`;
}
function paintGallery() {
  const host = $("gallery-body");
  if (!host) return;
  const filtered = GALLERY.filter === "all" ? GALLERY.docs : GALLERY.docs.filter((d) => mediaKind(d.mime, d.name) === GALLERY.filter);
  const counts = { image: 0, video: 0, audio: 0, other: 0 };
  GALLERY.docs.forEach((d) => { counts[mediaKind(d.mime, d.name)] = (counts[mediaKind(d.mime, d.name)] || 0) + 1; });
  const groups = new Map();
  filtered.forEach((d) => {
    const g = galleryMonthKey(d);
    if (!groups.has(g.sort)) groups.set(g.sort, { label: g.label, items: [] });
    groups.get(g.sort).items.push(d);
  });
  const sortedKeys = [...groups.keys()].sort((a, b) => b.localeCompare(a));
  const indexOf = new Map(filtered.map((d, i) => [d, i]));
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Total files", GALLERY.docs.length, "Images, video & audio", "")}
      ${statTile("Images", counts.image || 0, "", "")}
      ${statTile("Videos", counts.video || 0, "", "")}
      ${statTile("Audio", counts.audio || 0, "", "")}
    </div>
    <div class="card-head" style="margin:18px 0 12px;">
      <div><h3 style="font-size:13px;">Media</h3>
        <span class="hint">Auto-organized into month folders by the date each file was taken (read from the photo itself where
          possible) — not the date it was uploaded. Click any tile to preview it in full, without downloading.</span></div>
      <span style="display:flex;gap:6px;flex-wrap:wrap;">
        ${["all", "image", "video", "audio"].map((k) => `<button class="btn${GALLERY.filter === k ? " active" : ""}" data-gfilter="${k}" type="button">${k === "all" ? "All" : k[0].toUpperCase() + k.slice(1) + "s"}</button>`).join("")}
        ${CAN_EDIT ? `<label class="btn primary" style="cursor:pointer;display:inline-flex;">Upload media<input type="file" id="gallery-file" accept="image/*,video/*,audio/*" multiple hidden></label>` : ""}
      </span>
    </div>
    <div id="gallery-msg" style="font-size:11.5px;color:var(--ink-muted);margin-bottom:8px;"></div>
    <div id="gallery-groups">
      ${filtered.length ? sortedKeys.map((k) => {
        const g = groups.get(k);
        return `<div class="gallery-group">
          <div class="gallery-group-head"><h4>${esc(g.label)}</h4><span class="hint">${g.items.length} file${g.items.length === 1 ? "" : "s"}</span></div>
          <div class="gallery-grid">${g.items.map((d) => galleryTileHtml(d, indexOf.get(d))).join("")}</div>
        </div>`;
      }).join("") : stateHtml("empty", GALLERY.docs.length ? "No files match this filter." : "No media uploaded yet — add photos, video or audio with “Upload media”.")}
    </div>`;

  host.querySelectorAll("[data-gfilter]").forEach((b) => (b.onclick = () => { GALLERY.filter = b.dataset.gfilter; paintGallery(); }));
  host.querySelectorAll("[data-gi]").forEach((b) => (b.onclick = () => openLightbox(filtered, +b.dataset.gi)));
  const fi = host.querySelector("#gallery-file");
  if (fi) fi.onchange = () => uploadGalleryFiles([...fi.files], host.querySelector("#gallery-msg"), fi);
}
async function refreshGallery() {
  const host = $("gallery-body");
  if (host && !GALLERY.docs.length) host.innerHTML = stateHtml("loading", "Loading gallery…");
  try {
    const docs = await repo.listDocs(orgId, "gallery", null);
    const urlMap = await repo.docPreviewUrls(docs.map((d) => d.path)).catch(() => new Map());
    GALLERY.docs = docs;
    GALLERY.urls = urlMap;
    paintGallery();
  } catch (e) {
    if (host) host.innerHTML = stateHtml("error", "Couldn't load the gallery. " + (e.message || e));
  }
}
function renderGallery() { refreshGallery(); }
async function uploadGalleryFiles(files, msgEl, input) {
  if (!files.length) return;
  const max = 200 * 1048576;
  let ok = 0, failed = 0;
  for (const f of files) {
    if (f.size > max) { failed++; continue; }
    if (msgEl) msgEl.textContent = `Uploading ${f.name}… (${ok + failed + 1}/${files.length})`;
    try {
      const kind = mediaKind(f.type, f.name);
      const takenOn = await fileTakenOn(f, kind);
      await repo.uploadDoc(orgId, "gallery", null, f, { taken_on: takenOn });
      bumpDocCount("gallery", null, 1);
      ok++;
    } catch (e) { failed++; }
  }
  if (input) input.value = "";
  if (msgEl) msgEl.textContent = failed ? `Uploaded ${ok}, ${failed} failed (max 200 MB each).` : `Uploaded ${ok} file${ok === 1 ? "" : "s"}.`;
  await refreshGallery();
  if (onChange) onChange();
}
/* Lightbox — browse full-size without opening a new tab or downloading;
   Prev/Next and Esc/arrow keys move within the currently filtered set. */
function openLightbox(list, index) {
  let i = index;
  const scrim = document.createElement("div");
  scrim.className = "modal-scrim cpa-dash lightbox-scrim";
  document.body.appendChild(scrim);
  const close = () => { document.removeEventListener("keydown", onKey); scrim.remove(); };
  const onKey = (e) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") show(i - 1);
    else if (e.key === "ArrowRight") show(i + 1);
  };
  document.addEventListener("keydown", onKey);
  function show(n) {
    i = (n + list.length) % list.length;
    const d = list[i];
    const kind = mediaKind(d.mime, d.name);
    const url = GALLERY.urls.get(d.path) || "";
    const media = kind === "image" ? `<img src="${esc(url)}" alt="${esc(d.name)}">`
      : kind === "video" ? `<video src="${esc(url)}" controls autoplay></video>`
      : kind === "audio" ? `<div class="lightbox-audio">${AUDIO_ICON}<audio src="${esc(url)}" controls autoplay></audio></div>`
      : `<div class="lightbox-audio">${FILE_ICON}<p class="hint">Preview isn't available for this file type.</p></div>`;
    scrim.innerHTML = `
      <div class="lightbox" role="dialog" aria-modal="true" aria-label="${esc(d.name)}">
        <button class="lightbox-close" data-act="close" type="button" aria-label="Close">&times;</button>
        ${list.length > 1 ? `<button class="lightbox-nav prev" data-act="prev" type="button" aria-label="Previous">&#8249;</button>
        <button class="lightbox-nav next" data-act="next" type="button" aria-label="Next">&#8250;</button>` : ""}
        <div class="lightbox-media">${media}</div>
        <div class="lightbox-info">
          <div><b>${esc(d.name)}</b><span class="hint">${esc(galleryMonthKey(d).label)} · ${fmtBytes(d.size)}</span></div>
          <span class="row-actions">
            <a class="btn" href="${esc(url)}" download="${esc(d.name)}" target="_blank" rel="noopener">Download</a>
            ${CAN_EDIT ? `<button class="btn danger" data-act="delete" type="button">Delete</button>` : ""}
          </span>
        </div>
      </div>`;
    scrim.querySelector('[data-act="close"]').onclick = close;
    scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); }, { once: true });
    const prevBtn = scrim.querySelector('[data-act="prev"]'); if (prevBtn) prevBtn.onclick = () => show(i - 1);
    const nextBtn = scrim.querySelector('[data-act="next"]'); if (nextBtn) nextBtn.onclick = () => show(i + 1);
    const delBtn = scrim.querySelector('[data-act="delete"]');
    if (delBtn) delBtn.onclick = () => confirmModal(`Delete "${d.name}"? This can't be undone.`, async () => {
      try {
        await repo.deleteDoc(d);
        bumpDocCount("gallery", null, -1);
        close();
        await refreshGallery();
        if (onChange) onChange();
      } catch (e) { toast("Couldn't delete: " + (e.message || e), true); }
    });
  }
  show(i);
}

const BENE_TABS = [
  { id: "register", label: "Master Register" },
  { id: "intake", label: "Intake" },
  { id: "applications", label: "New Applications" },
  { id: "verification", label: "Verification" },
  { id: "households", label: "Households" },
  { id: "trees", label: "Family Trees" },
  { id: "succession", label: "Succession" },
  { id: "deceased", label: "Deceased Members" },
  { id: "birthdays", label: "Birthdays" },
  { id: "disputes", label: "Duplicate / Conflict" },
  { id: "evidence", label: "Verification Evidence" },
];
const BENE_PANELS = {
  register: renderBeneRegister, intake: renderBeneIntake, applications: renderBeneApplications, verification: renderBeneVerification, households: renderBeneHouseholds, trees: renderBeneFamilyTrees,
  succession: renderBeneSuccession, deceased: renderBeneDeceased, birthdays: renderBeneBirthdays, disputes: renderBeneDisputes, evidence: renderBeneEvidence,
};
/* rollups: use the live register when it has rows, else the figures singleton */
function beneRollup() {
  const reg = DATA.beneficiaryCentre.register || [];
  if (!reg.length) return { ...DATA.beneficiary, fromRegister: false };
  const active = reg.filter((r) => r[8] !== "Removed");
  const c = (p) => active.filter(p).length;
  return {
    total: active.length,
    verified: c((r) => r[9] === "Verified"),
    pending: c((r) => r[9] === "Pending"),
    disputed: c((r) => r[9] === "Disputed" || r[9] === "Rejected"),
    female: c((r) => /^f/i.test(r[2])),
    male: c((r) => /^m/i.test(r[2])),
    households: new Set(active.map((r) => r[5]).filter(Boolean)).size,
    succession: (DATA.beneficiaryCentre.succession || []).filter((s) => !["Registered", "Rejected"].includes(s[6])).length,
    fromRegister: true,
  };
}
/* the strip of sub-tabs + the banners above the panel (also redrawn on its own when the Intake count changes) */
function paintBeneStrip() {
  const strip = $("beneficiary-subtabs");
  const cur = SUBTAB.beneficiary || "register";
  const due = birthdayDue(0), inNew = DATA.intakeNew || 0;
  const appsOpen = appOpenCount();
  const tabs = BENE_TABS.map((t) => (t.id === "birthdays" && due.length ? { ...t, label: `Birthdays (${due.length})` } : t.id === "intake" && inNew ? { ...t, label: `Intake (${inNew} new)` }
    : t.id === "applications" && appsOpen ? { ...t, label: `New Applications (${appsOpen})` } : t));
  const names = due.slice(0, 3).map((x) => `${(String(x.r[1]).trim().split(/\s+/)[0] || "")} (${x.info.turns})`).join(", ") + (due.length > 3 ? ` and ${due.length - 3} more` : "");
  const posterN = CAN_EDIT && cur !== "birthdays" && !posterDoneToday(orgId, isoDay(new Date())) ? posterPeople(0).people.length : 0;
  const posterBtn = posterN ? `<button type="button" class="btn small primary" data-bposter-go title="One poster listing everyone whose birthday it is, ready for WhatsApp Status">Create the poster</button>` : "";
  strip.innerHTML = subtabStrip("beneficiary", tabs)
    + (due.length && cur !== "birthdays" ? `<div class="illus-banner" role="note" style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <span>Birthday today: <b>${esc(names)}</b></span><span style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap;">${posterBtn}<button type="button" class="btn small" data-bday-go>Send wishes</button></span></div>`
      : posterN ? `<div class="illus-banner" role="note" style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
        <span>${posterN} birthday${posterN > 1 ? "s" : ""} today — time for the <b>shoutout poster</b> on WhatsApp Status</span><span style="margin-left:auto;">${posterBtn}</span></div>` : "");
  const pendDn = DATA.deathNotices || [];
  if (pendDn.length && CAN_EDIT) strip.insertAdjacentHTML("beforeend", `<div class="illus-banner" role="note" style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
    <span>Condolence notice waiting: <b>${esc(pendDn.map((n) => n.name).slice(0, 2).join(", "))}${pendDn.length > 2 ? ` and ${pendDn.length - 2} more` : ""}</b></span><button type="button" class="btn small" data-dn-go style="margin-left:auto;">Review &amp; send</button></div>`);
  if (inNew && CAN_EDIT && cur !== "intake") strip.insertAdjacentHTML("beforeend", `<div class="illus-banner" role="note" style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
    <span>Documents waiting in Intake: <b>${inNew} new submission${inNew > 1 ? "s" : ""}</b> from members</span><button type="button" class="btn small" data-intake-go style="margin-left:auto;">Review</button></div>`);
  wireSubtabs(strip);
  const dnGo = strip.querySelector("[data-dn-go]");
  if (dnGo) dnGo.onclick = () => { location.hash = "#/v/communication"; };
  const go = strip.querySelector("[data-bday-go]");
  if (go) go.onclick = () => { SUBTAB.beneficiary = "birthdays"; renderCurrent(); };
  const ig = strip.querySelector("[data-intake-go]");
  if (ig) ig.onclick = () => { SUBTAB.beneficiary = "intake"; renderCurrent(); };
  const bp = strip.querySelector("[data-bposter-go]");
  if (bp) bp.onclick = openShoutout;
}
function renderBeneficiary() {
  paintBeneStrip();
  (BENE_PANELS[SUBTAB.beneficiary || "register"] || renderBeneRegister)($("beneficiary-body"));
}
const BENE_STATUSES = ["Active", "Deceased", "Removed", "Transferred"];
const VERIF_STATUSES = ["Verified", "Pending", "Disputed", "Rejected"];
const MARITAL_STATUSES = ["", "Single", "Married", "Customary marriage", "Widowed", "Divorced", "Separated"];
/* Every person in a household's family tree — the ODI, the Family
   Representative, each descendant — is a real beneficiary; this is the
   structured "which one are they" tag, set automatically when extracted
   from Household Records (see extractOneHousehold) or picked manually for
   a beneficiary added straight into the register. */
const HOUSEHOLD_ROLES = ["", "ODI", "Family Representative", "1st Descendant", "2nd Descendant", "3rd Descendant", "4th Descendant", "5th Descendant", "6th Descendant", "7th Descendant"];
const BENEFIT_BASIS_OPTIONS = ["", "Per Household", "Per Capita"];

function beneStats() {
  const b = beneRollup();
  const t = b.total || 1;
  return [
    statTile("On Register", (b.total || 0).toLocaleString(), b.fromRegister ? "Live count from records" : "From figures", ""),
    statTile("Verified", (b.verified || 0).toLocaleString(), fmtPct(b.verified / t * 100) + " of active", "good"),
    statTile("Pending", (b.pending || 0).toLocaleString(), fmtPct(b.pending / t * 100) + " of active", b.pending ? "warning" : "good"),
    statTile("Disputed / Rejected", (b.disputed || 0).toLocaleString(), fmtPct(b.disputed / t * 100) + " of active", b.disputed ? "critical" : "good"),
  ];
}
/* ============ Membership cards (Master Register → Card) ============
   A credit-card-sized (85.6 × 54 mm) member card, designed on screen and printed from the
   browser (single card, a selection, or all active members, 4 front+back pairs per A4 page).
   Uses the CPA's own Brand Box logo/colours. Shows only the masked ID (last 4), never the
   date of birth. The QR encodes "CPA360|<reg>|<member no>|<check code>" — scan it with any
   phone and search the member no. in the register. The check code is a short fingerprint of
   reg + member no. + name: if the name on the register changes, an old card's code no longer
   matches, which flags a stale or altered card. Member photos live in the documents store
   (section "member-photo"), resized to ≤480px on upload. */
/* ODI link. A beneficiary belongs to a household in the ODI register (Household Records) through
   `household_ref` (register column 5 = Household ID, e.g. MCPA-012). The household row carries the ODI. */
const hhList = () => DATA.beneficiaryCentre.households || [];
const householdOf = (ref) => (ref ? hhList().find((h) => h[0] === ref) || null : null);
const odiNameOf = (h) => (h ? String(h[2] || h[1] || "").trim() : "");
const hhOptionLabel = (h) => `${h[0]} · ${odiNameOf(h) || "(no ODI name)"}`;
function hhChoices(currentRef) {
  const labels = [...hhList()].sort((a, b) => String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true })).map(hhOptionLabel);
  let current = "";
  if (currentRef) {
    const h = householdOf(currentRef);
    current = h ? hhOptionLabel(h) : `${currentRef} (not in the ODI register)`;
    if (!h) labels.unshift(current);
  }
  return { options: ["", ...labels], current };
}
/* Lineage picker in the member form: the other people of the same household, labelled "Name · ref". */
const parentMembers = (r) => (DATA.beneficiaryCentre.register || []).filter((x) => x !== r && r[5] && x[5] === r[5] && x[0] && x[8] !== "Removed");
const parentLabel = (x) => `${x[1]} · ${x[0]}`;
function parentOptions(r) {
  const ms = parentMembers(r), cur = ms.find((x) => x[0] === (r[14] || ""));
  return { options: ["", ...ms.map(parentLabel)], current: cur ? parentLabel(cur) : "" };
}
const refFromParentLabel = (label, r) => { const m = parentMembers(r).find((x) => parentLabel(x) === label); return m ? m[0] : ""; };
const refFromHhLabel = (l) => String(l || "").split(" · ")[0].replace(/ \(not in the ODI register\)$/, "").trim();
function inferHouseholdRole(h, name) {
  const n = String(name || "").trim().toLowerCase();
  if (!h || !n) return "";
  const hit = [[h[2], "ODI"], [h[1], "Family Representative"], [h[4], "1st Descendant"], [h[6], "2nd Descendant"], [h[8], "3rd Descendant"], [h[10], "4th Descendant"],
    [h[24], "5th Descendant"], [h[26], "6th Descendant"], [h[28], "7th Descendant"]]
    .find(([nm]) => String(nm || "").trim().toLowerCase() === n);
  return hit ? hit[1] : "";
}
function gotoHousehold(ref) { SUBTAB.beneficiary = "households"; bulkState("bene-households").q = ref; renderCurrent(); }
function gotoHouseholdMembers(ref) { SUBTAB.beneficiary = "register"; bulkState("bene-register").q = ref; renderCurrent(); }
const IDCARD = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16.2c.6-1.5 1.7-2.2 3-2.2s2.4.7 3 2.2M15 10h3.5M15 13h3.5"/></svg>';
const CARD_STYLES = [["brand", "Brand band"], ["dark", "Dark"], ["clean", "Clean"]];
const CARD_CSS = `
.mc{--p:#1c3a68;--s:#2f7d4f;--g:#b98a2e;position:relative;box-sizing:border-box;width:85.6mm;height:54mm;border-radius:3.2mm;overflow:hidden;background:#fff;color:#14203a;font-family:"Public Sans","Segoe UI",Arial,sans-serif;line-height:1.2;box-shadow:0 0 0 .2mm rgba(0,0,0,.2);-webkit-print-color-adjust:exact;print-color-adjust:exact;flex:none;}
.mc *{box-sizing:border-box;margin:0;}
.mc-head{position:absolute;left:0;right:0;top:0;height:14mm;background:linear-gradient(100deg,var(--p),var(--s));color:#fff;display:flex;align-items:center;gap:2.4mm;padding:0 4mm;}
.mc-logo{width:9mm;height:9mm;border-radius:2mm;background:#fff;display:grid;place-items:center;overflow:hidden;flex:none;font-weight:800;font-size:4.4mm;color:var(--p);}
.mc-logo img{width:100%;height:100%;object-fit:contain;padding:.6mm;}
.mc-org{min-width:0;flex:1;}
.mc-org b{display:block;font-size:3.2mm;font-weight:800;letter-spacing:.1mm;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.mc-org span{display:block;font-size:1.9mm;letter-spacing:.45mm;text-transform:uppercase;opacity:.88;margin-top:.5mm;}
.mc-acc{position:absolute;left:0;right:0;top:14mm;height:.9mm;background:var(--g);}
.mc-body{position:absolute;left:4mm;right:4mm;top:17.4mm;bottom:8.8mm;display:flex;gap:3.6mm;}
.mc-photo{width:21mm;height:26mm;border-radius:1.8mm;background:color-mix(in srgb,var(--p) 12%,#fff);border:.3mm solid color-mix(in srgb,var(--p) 30%,#fff);display:grid;place-items:center;overflow:hidden;flex:none;color:var(--p);font-weight:800;font-size:8mm;}
.mc-photo img{width:100%;height:100%;object-fit:cover;object-position:center 20%;}
.mc-info{min-width:0;flex:1;display:flex;flex-direction:column;}
.mc-name{font-size:3.9mm;font-weight:800;line-height:1.12;color:var(--p);margin-bottom:1.2mm;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
.mc-grid{display:grid;grid-template-columns:1fr 1fr;gap:1mm 2.4mm;}
.mc-grid .span2{grid-column:1/-1;min-width:0;}
.mc-k{font-size:1.7mm;letter-spacing:.35mm;text-transform:uppercase;color:#6b7386;}
.mc-v{font-size:2.6mm;font-weight:700;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.mc-v.mono{font-family:"IBM Plex Mono",ui-monospace,Consolas,monospace;font-size:2.5mm;}
.mc-foot{position:absolute;left:0;right:0;bottom:0;height:7mm;background:color-mix(in srgb,var(--p) 8%,#fff);border-top:.25mm solid color-mix(in srgb,var(--p) 18%,#fff);display:flex;align-items:center;justify-content:space-between;gap:2mm;padding:0 4mm;font-size:2.2mm;color:#4d5871;}
.mc-foot .mono{font-family:"IBM Plex Mono",ui-monospace,Consolas,monospace;}
.mc-chip{display:inline-block;padding:.45mm 1.7mm;border-radius:99px;font-size:2mm;font-weight:800;letter-spacing:.2mm;text-transform:uppercase;background:#e2f4e6;color:#0f6b30;white-space:nowrap;}
.mc-chip.warn{background:#fdf0d6;color:#8a5a00;} .mc-chip.bad{background:#fbe1e1;color:#a02a2a;}
.mc-wm{position:absolute;inset:0;display:grid;place-items:center;pointer-events:none;}
.mc-wm span{transform:rotate(-22deg);font-size:8.5mm;font-weight:900;letter-spacing:1mm;color:rgba(192,52,52,.26);border:.8mm solid rgba(192,52,52,.26);padding:.6mm 3mm;border-radius:1.5mm;white-space:nowrap;}
.mc-stripe{position:absolute;left:0;right:0;top:4.5mm;height:7.2mm;background:var(--p);display:flex;align-items:center;padding:0 4mm;color:#fff;font-size:2mm;letter-spacing:.25mm;text-transform:uppercase;font-weight:700;}
.mc-stripe span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.mc-qr{position:absolute;left:4mm;top:14.4mm;width:24mm;}
.mc-qr svg{width:24mm;height:24mm;display:block;border-radius:.6mm;}
.mc-qr small{display:block;text-align:center;font-family:"IBM Plex Mono",ui-monospace,Consolas,monospace;font-size:2.2mm;margin-top:.7mm;letter-spacing:.3mm;}
.mc-terms{position:absolute;left:31mm;right:4mm;top:13.8mm;font-size:2mm;line-height:1.3;color:#3b465c;}
.mc-sig{position:absolute;left:31mm;right:4mm;bottom:9.6mm;display:flex;gap:3mm;}
.mc-chair-sig{position:absolute;left:50%;bottom:100%;transform:translateX(-50%);height:8.5mm;max-width:100%;width:auto;margin-bottom:.4mm;}
.mc-holder-sig{position:absolute;left:50%;bottom:100%;transform:translateX(-50%);height:8.5mm;max-width:100%;width:auto;margin-bottom:.4mm;}
.mc.dark .mc-chair-sig,.mc.dark .mc-holder-sig{filter:invert(1) brightness(1.6);}
.mc-sig div{flex:1;border-top:.25mm solid #8890a3;padding-top:.5mm;font-size:1.8mm;color:#6b7386;text-transform:uppercase;letter-spacing:.2mm;}
.mc.dark{background:linear-gradient(135deg,var(--p) 0%,color-mix(in srgb,var(--p) 62%,#000) 100%);color:#fff;}
.mc.dark .mc-head{background:transparent;} .mc.dark .mc-acc{height:.6mm;}
.mc.dark .mc-name{color:#fff;} .mc.dark .mc-k{color:rgba(255,255,255,.62);}
.mc.dark .mc-photo{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.35);color:#fff;}
.mc.dark .mc-foot{background:rgba(0,0,0,.28);border-color:rgba(255,255,255,.12);color:rgba(255,255,255,.88);}
.mc.dark .mc-stripe{background:rgba(0,0,0,.35);} .mc.dark .mc-terms{color:rgba(255,255,255,.82);}
.mc.dark .mc-sig div{border-color:rgba(255,255,255,.5);color:rgba(255,255,255,.7);} .mc.dark .mc-qr small{color:#fff;}
.mc.dark .mc-chip{background:rgba(255,255,255,.92);}
.mc.clean{box-shadow:0 0 0 .5mm var(--p);}
.mc.clean .mc-head{background:#fff;color:var(--p);} .mc.clean .mc-logo{box-shadow:0 0 0 .3mm var(--p);}
.mc.clean .mc-acc{background:var(--p);height:.5mm;} .mc.clean .mc-stripe{background:var(--p);}
`;
function ensureCardCss() {
  if (document.getElementById("mc-css")) return;
  const s = document.createElement("style");
  s.id = "mc-css"; s.textContent = CARD_CSS;
  document.head.appendChild(s);
}
function fnv1a(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
const cardCode = (r) => fnv1a(`${DATA.cpa.reg || ""}|${r[0] || ""}|${r[1] || ""}`).toString(36).toUpperCase().padStart(6, "0").slice(0, 6);
function cardPayload(r) { return `CPA360|${DATA.cpa.reg || ""}|${r[0] || ""}|${cardCode(r)}`.slice(0, 100); }
function cardPrefs() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem("cpa360.card." + orgId) || "{}"); } catch (e) {}
  const y = new Date().getFullYear() + 2;
  return { style: CARD_STYLES.some((s) => s[0] === p.style) ? p.style : "brand", valid: p.valid || `${y}-12-31` };
}
function saveCardPrefs(p) { try { localStorage.setItem("cpa360.card." + orgId, JSON.stringify(p)); } catch (e) {} }
function cardState(r) {
  if (r[8] !== "Active") return { wm: r[8] === "Deceased" ? "NOT VALID" : "NOT ACTIVE", chip: ["bad", r[8] || "Inactive"] };
  if (r[9] === "Verified") return { chip: ["", "Verified"] };
  return { chip: [r[9] === "Disputed" || r[9] === "Rejected" ? "bad" : "warn", (r[9] || "Unverified") + " verification"] };
}
function cardIssues(r) {
  const w = [];
  if (!(r[0] || "").trim()) w.push("This member has no register / member number — add one so the card and QR code identify them.");
  if (!(r[5] || "").trim()) w.push("No ODI / household linked — choose one below so the card shows the member's ODI.");
  else if (!householdOf(r[5])) w.push(`Household “${r[5]}” isn't in the ODI register (Beneficiaries → Households), so no ODI name can be shown.`);
  if (r[8] !== "Active") w.push(`Status is “${r[8]}” — the card prints with a NOT ACTIVE watermark.`);
  else if (r[9] !== "Verified") w.push(`Verification is “${r[9] || "not set"}” — cards are normally issued to verified members.`);
  return w;
}
const cardMonth = (s) => (s ? new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString("en-ZA", { month: "short", year: "numeric" }) : "—");
function cardVars() { return `--p:${esc(DATA.cpa.brandPrimary || "#1c3a68")};--s:${esc(DATA.cpa.brandSecondary || "#2f7d4f")};`; }
function cardFrontHtml(r, o) {
  const st = cardState(r), name = (r[1] || "").trim();
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  const logo = DATA.cpa.logoDataUrl ? `<img src="${DATA.cpa.logoDataUrl}" alt="">` : esc((DATA.cpa.name || "C")[0].toUpperCase());
  return `<div class="mc ${esc(o.style)}" style="${cardVars()}">
    <div class="mc-head"><div class="mc-logo">${logo}</div><div class="mc-org"><b>${esc(DATA.cpa.name || "")}</b><span>Membership card${DATA.cpa.reg ? " · " + esc(DATA.cpa.reg) : ""}</span></div></div>
    <div class="mc-acc"></div>
    <div class="mc-body">
      <div class="mc-photo">${o.photoUrl ? `<img src="${esc(o.photoUrl)}" alt="">` : esc(initials)}</div>
      <div class="mc-info"><div class="mc-name">${esc(name || "—")}</div>
        <div class="mc-grid">
          <div><div class="mc-k">Member no.</div><div class="mc-v mono">${esc(r[0] || "—")}</div></div>
          <div><div class="mc-k">Household</div><div class="mc-v mono">${esc(r[5] || "—")}</div></div>
          <div class="span2"><div class="mc-k">ODI</div><div class="mc-v">${esc(r[11] === "ODI" ? "Self (ODI)" : odiNameOf(householdOf(r[5])) || "Not linked")}</div></div>
          <div><div class="mc-k">Position</div><div class="mc-v">${esc(r[11] || "Member")}</div></div>
          <div><div class="mc-k">Member since</div><div class="mc-v">${esc(cardMonth(r[7]))}</div></div>
        </div></div>
    </div>
    <div class="mc-foot"><span class="mono">${r[4] ? "ID " + esc(r[4]) + " · " : ""}Valid to ${esc(cardMonth(o.valid))}</span><span class="mc-chip ${st.chip[0]}">${esc(st.chip[1])}</span></div>
    ${st.wm ? `<div class="mc-wm"><span>${esc(st.wm)}</span></div>` : ""}
  </div>`;
}
function cardBackHtml(r, o) {
  const cpa = DATA.cpa.name || "the association";
  let qr = "";
  try { qr = qrSvg(cardPayload(r), { dark: "#111", light: "#fff", quiet: 1 }); } catch (e) {}
  return `<div class="mc ${esc(o.style)}" style="${cardVars()}">
    <div class="mc-stripe"><span>Property of ${esc(cpa)}</span></div>
    <div class="mc-qr">${qr}<small>${esc(cardCode(r))}</small></div>
    <div class="mc-terms">This card identifies the holder as a member of ${esc(cpa)}${DATA.cpa.reg ? " (" + esc(DATA.cpa.reg) + ")" : ""}. It remains the property of the association, is not transferable, and is valid only while membership is in good standing. If found, please return it to ${esc(cpa)}${DATA.cpa.region ? ", " + esc(DATA.cpa.region) : ""}.</div>
    <div class="mc-sig"><div style="position:relative;">${o.sigUrl ? `<img class="mc-holder-sig" src="${esc(o.sigUrl)}" alt="">` : ""}Holder's signature</div><div style="position:relative;">${DATA.cpa.chairSig ? `<img class="mc-chair-sig" src="${DATA.cpa.chairSig}" alt="">` : ""}Chairperson</div></div>
    <div class="mc-foot" style="height:6mm;font-size:2mm;"><span>Issued with CPA360&trade;</span><span class="mono">${esc(r[0] || "")}</span></div>
  </div>`;
}
async function cardPhotoUrl(r) {
  if (!r._id) return "";
  try {
    const docs = await repo.listDocs(orgId, "member-photo", r._id);
    return docs[0] ? await repo.docPreviewUrl(docs[0].path) : "";
  } catch (e) { return ""; }
}
async function cardPhotoMap() {
  const out = new Map();
  try {
    const docs = await repo.listDocsBySection(orgId, "member-photo");
    const latest = new Map();
    docs.forEach((d) => { if (!latest.has(String(d.ref_id))) latest.set(String(d.ref_id), d); });
    const urls = await repo.docPreviewUrls([...latest.values()].map((d) => d.path));
    latest.forEach((d, id) => { const u = urls.get(d.path); if (u) out.set(id, u); });
  } catch (e) {}
  return out;
}
/* Card holder's own signature (printed on the back of the card above "Holder's signature").
   Stored like the photo: a small transparent PNG in the private document store, section
   "member-signature", newest wins. Attached from a photo/scan or drawn live on screen. */
async function cardSigUrl(r) {
  if (!r._id) return "";
  try {
    const docs = await repo.listDocs(orgId, "member-signature", r._id);
    return docs[0] ? await repo.docPreviewUrl(docs[0].path) : "";
  } catch (e) { return ""; }
}
async function cardSigMap() {
  const out = new Map();
  try {
    const docs = await repo.listDocsBySection(orgId, "member-signature");
    const latest = new Map();
    docs.forEach((d) => { if (!latest.has(String(d.ref_id))) latest.set(String(d.ref_id), d); });
    const urls = await repo.docPreviewUrls([...latest.values()].map((d) => d.path));
    latest.forEach((d, id) => { const u = urls.get(d.path); if (u) out.set(id, u); });
  } catch (e) {}
  return out;
}
async function saveHolderSignature(r, blob) {
  const file = new File([blob], `signature-${Date.now()}.png`, { type: "image/png" });
  const doc = await repo.uploadDoc(orgId, "member-signature", r._id, file);
  bumpDocCount("member-signature", r._id, 1);
  for (const d of await repo.listDocs(orgId, "member-signature", r._id)) {
    if (d.id !== doc.id) { await repo.deleteDoc(d); bumpDocCount("member-signature", r._id, -1); }
  }
}
/* Pop-up signature pad: the card holder signs with a finger, stylus or mouse. Calls
   onSave(pngBlob) with a transparent PNG cropped to the ink. */
function drawSignatureModal({ title, who, onSave }) {
  const { scrim, close } = govModal(title, `
    <p class="hint" style="margin:0 0 8px;">${who ? `<b>${esc(who)}</b>, sign` : "Sign"} inside the box with your finger, a stylus or the mouse. Use Undo or Clear to try again.</p>
    <div class="sg-wrap"><canvas id="sg-cv" aria-label="Signature pad"></canvas><div class="sg-line"></div><span class="sg-x" aria-hidden="true">&times;</span></div>
    <div id="sg-msg" class="hint" role="status" style="margin-top:8px;min-height:18px;"></div>`,
    `<button class="btn" data-act="close" type="button">Cancel</button>
     <button class="btn" id="sg-undo" type="button" disabled>Undo</button><button class="btn" id="sg-clear" type="button" disabled>Clear</button>
     <button class="btn primary" id="sg-save" type="button" disabled>Save signature</button>`, 640);
  const $s = (q) => scrim.querySelector(q), cv = $s("#sg-cv"), ctx = cv.getContext("2d");
  const INK = "#14203a", W = 2.6;
  let strokes = [], cur = null, dpr = 1;
  const stroke = (c, pts, k = 1, ox = 0, oy = 0) => {
    c.beginPath(); c.lineWidth = W * k; c.strokeStyle = INK; c.fillStyle = INK; c.lineCap = "round"; c.lineJoin = "round";
    const P = pts.map((p) => [(p.x - ox) * k, (p.y - oy) * k]);
    if (P.length === 1) { c.arc(P[0][0], P[0][1], W * k / 2, 0, Math.PI * 2); c.fill(); return; }
    c.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length - 1; i++) c.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
    c.lineTo(P[P.length - 1][0], P[P.length - 1][1]); c.stroke();
  };
  const sync = () => {
    const has = strokes.length > 0;
    $s("#sg-undo").disabled = !has; $s("#sg-clear").disabled = !has; $s("#sg-save").disabled = !has;
  };
  const redraw = () => { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); strokes.forEach((s) => stroke(ctx, s)); };
  const fit = () => { const b = cv.getBoundingClientRect(); dpr = window.devicePixelRatio || 1; cv.width = Math.round(b.width * dpr); cv.height = Math.round(b.height * dpr); redraw(); };
  fit();
  const pt = (e) => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  cv.addEventListener("pointerdown", (e) => { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {} cur = [pt(e)]; strokes.push(cur); redraw(); sync(); });
  cv.addEventListener("pointermove", (e) => { if (!cur) return; e.preventDefault(); const evs = (e.getCoalescedEvents && e.getCoalescedEvents()) || []; (evs.length ? evs : [e]).forEach((ev) => cur.push(pt(ev))); redraw(); });
  const end = () => { cur = null; };
  cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
  $s("#sg-undo").onclick = () => { strokes.pop(); redraw(); sync(); };
  $s("#sg-clear").onclick = () => { strokes = []; redraw(); sync(); };
  $s("#sg-save").onclick = async () => {
    const msg = $s("#sg-msg"), all = strokes.flat();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    all.forEach((p) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
    if (all.length < 6 || x1 - x0 < 24) { msg.textContent = "That looks too small to be a signature — please sign a little larger."; return; }
    const pad = 4, bw = x1 - x0 + pad * 2, bh = y1 - y0 + pad * 2, k = Math.min(3, 800 / bw);
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(bw * k)); out.height = Math.max(1, Math.round(bh * k));
    const oc = out.getContext("2d");
    strokes.forEach((s) => stroke(oc, s, k, x0 - pad, y0 - pad));
    const blob = await new Promise((res) => out.toBlob(res, "image/png"));
    if (!blob) { msg.textContent = "Couldn't capture the signature — try again."; return; }
    $s("#sg-save").disabled = true; msg.textContent = "Saving…";
    try { await onSave(blob); close(); }
    catch (e) { msg.textContent = "Couldn't save: " + ((e && e.message) || e); $s("#sg-save").disabled = false; }
  };
}
async function resizeMemberPhoto(file, max = 480) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.86));
  return new File([blob], `member-${Date.now()}.jpg`, { type: "image/jpeg" });
}
async function printMemberCards(rows, o) {
  if (!rows.length) { toast("No members to print.", true); return; }
  toast(`Preparing ${rows.length} card${rows.length > 1 ? "s" : ""}…`);
  const photos = rows.length === 1 ? new Map(o.photoUrl ? [[String(rows[0]._id), o.photoUrl]] : []) : await cardPhotoMap();
  const sigs = rows.length === 1 ? new Map(o.sigUrl ? [[String(rows[0]._id), o.sigUrl]] : []) : await cardSigMap();
  const pairs = rows.map((r) => `<div class="pair">${cardFrontHtml(r, { ...o, photoUrl: photos.get(String(r._id)) || "" })}${cardBackHtml(r, { ...o, sigUrl: sigs.get(String(r._id)) || "" })}</div>`).join("");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Membership cards — ${esc(DATA.cpa.name || "")}</title>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;600;700;800;900&family=IBM+Plex+Mono:wght@500;600&display=swap">
    <style>${CARD_CSS}
      @page{size:A4;margin:10mm}
      body{margin:0;font-family:"Public Sans","Segoe UI",Arial,sans-serif;background:#fff;color:#14203a;}
      .bar{position:sticky;top:0;background:#14203a;color:#fff;padding:10px 16px;display:flex;gap:14px;align-items:center;font-size:13px;z-index:9;}
      .bar button{background:#b98a2e;color:#fff;border:0;border-radius:8px;padding:8px 16px;font-weight:700;cursor:pointer;font-size:13px;}
      .sheet{display:flex;flex-direction:column;gap:6mm;align-items:center;padding:10mm 0;}
      .pair{display:flex;gap:6mm;break-inside:avoid;page-break-inside:avoid;}
      @media print{.bar{display:none}.sheet{padding:0}}
    </style></head><body>
    <div class="bar"><button onclick="window.print()">Print</button><span>${rows.length} card${rows.length > 1 ? "s" : ""} · front + back side by side · 4 per A4 page · tick “Background graphics” if colours look washed out · cut along the card edges</span></div>
    <div class="sheet">${pairs}</div></body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const w = window.open(url, "_blank");
  if (!w) { toast("Please allow pop-ups to print the cards.", true); URL.revokeObjectURL(url); return; }
  w.opener = null;
  w.addEventListener("load", () => { setTimeout(() => { try { w.print(); } catch (e) {} }, 500); setTimeout(() => URL.revokeObjectURL(url), 60000); });
}
/* ---- card as an image (PNG) ----
   The card's own HTML/CSS is drawn through an SVG <foreignObject> onto a canvas — no library.
   Fonts and the member photo are inlined as data: URLs first, otherwise the browser would
   either substitute fonts or refuse to export a canvas that touched a cross-origin picture. */
let _cardFontCss = null;
const blobToDataUrl = (b) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });
async function cardFontCss() {
  if (_cardFontCss !== null) return _cardFontCss;
  _cardFontCss = "";
  try {
    const css = await fetch("https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;600;700;800;900&family=IBM+Plex+Mono:wght@500;600&display=swap").then((r) => r.text());
    const blocks = css.split(/(?=\/\* [a-z-]+ \*\/)/).filter((b) => /^\/\* latin \*\//.test(b));
    let out = "";
    for (const b of blocks) {
      const m = b.match(/url\((https:[^)]+)\)/);
      if (!m) continue;
      const data = await blobToDataUrl(await fetch(m[1]).then((r) => r.blob()));
      out += b.replace(/^\/\* latin \*\/\s*/, "").replace(m[1], data);
    }
    _cardFontCss = out;
  } catch (e) { /* offline: the card falls back to system fonts */ }
  return _cardFontCss;
}
async function cardPng(r, side, o, dpi = 300) {
  let photo = "";
  let sig = "";
  if (side === "front" && o.photoUrl) { try { photo = await blobToDataUrl(await fetch(o.photoUrl).then((x) => x.blob())); } catch (e) {} }
  if (side === "back" && o.sigUrl) { try { sig = await blobToDataUrl(await fetch(o.sigUrl).then((x) => x.blob())); } catch (e) {} }
  const holder = document.createElement("div");
  holder.innerHTML = side === "front" ? cardFrontHtml(r, { ...o, photoUrl: photo }) : cardBackHtml(r, { ...o, sigUrl: sig });
  const xhtml = new XMLSerializer().serializeToString(holder.firstElementChild);
  const css = (CARD_CSS + (await cardFontCss()) + ".mc{box-shadow:none !important}").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const W = 85.6 * 96 / 25.4, H = 54 * 96 / 25.4;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${W}px;height:${H}px;"><style>${css}</style>${xhtml}</div></foreignObject></svg>`;
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("render failed")); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
  const k = dpi / 96, c = document.createElement("canvas");
  c.width = Math.round(W * k); c.height = Math.round(H * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("export failed"))), "image/png"));
}
async function downloadCardImage(r, side, o) {
  toast("Preparing image…");
  try {
    const blob = await cardPng(r, side, o);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `Card-${govSafe(r[0] || r[1])}-${side}.png`; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast(`Card ${side} saved as an image.`);
  } catch (e) { toast("Couldn't make the image: " + (e.message || e), true); }
}

/* ---- registration & verification receipt ----
   Issued only for members whose verification is "Verified". States the member was added to the
   Master Beneficiary Register and verified, with the date verified (stamped by stampVerifiedDates). */
const RECEIPT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>';
const canIssueReceipt = (r) => r[9] === "Verified";
const receiptNo = (r) => `RCT-${r[0] || "NOREF"}-${cardCode(r)}`;
function receiptBody(r, withQr) {
  const h = householdOf(r[5]);
  const odi = r[11] === "ODI" ? "Self (ODI)" : odiNameOf(h) || "—";
  const cpa = esc(DATA.cpa.name || "the association");
  let qr = "";
  if (withQr) { try { qr = qrSvg(cardPayload(r), { quiet: 1 }); } catch (e) {} }
  const row = (k, v) => `<tr><td style="width:34%;font-weight:600;">${esc(k)}</td><td>${v}</td></tr>`;
  // the receipt is dated the day the member was verified (members verified before dates were
  // tracked fall back to the day they joined; with neither, today)
  const rdate = fmtDay(r[12] || r[7] || isoDay(new Date()));
  return `
    <p style="text-align:right;margin:0 0 6pt;">Receipt no. <b>${esc(receiptNo(r))}</b><br>Date: ${esc(rdate)}</p>
    <p>This is to certify that <b>${esc(r[1] || "")}</b>${r[4] ? ` (ID ${esc(r[4])})` : ""} has been <b>added to the Master Beneficiary Register</b> of
      <b>${cpa}</b>${DATA.cpa.reg ? ` (${esc(DATA.cpa.reg)})` : ""} and that the membership has been <b>verified</b> by the association.</p>
    <h2>Member</h2>
    <table>
      ${row("Full name", esc(r[1] || ""))}
      ${row("Member no.", esc(r[0] || "—"))}
      ${row("ID number (masked)", esc(r[4] || "—"))}
      ${row("Household", esc(r[5] || "—"))}
      ${row("ODI", esc(odi))}
      ${row("Family position", esc(r[11] || "Member"))}
      ${row("Added to the register / joined", esc(fmtDay(r[7]) || "—"))}
    </table>
    <h2>Verification</h2>
    <table>
      ${row("Verification status", "<b>Verified</b>")}
      ${row("Date verified", esc(fmtDay(r[12] || r[7])) || "Recorded as verified (date was not captured)")}
      ${row("Status on the register", esc(r[8] || "—"))}
    </table>
    <table class="sig" style="margin-top:14pt;"><tr><th>Secretary &mdash; signature</th><th>Chairperson &mdash; signature</th><th>Date</th></tr><tr><td>${sigCell("secretary")}&nbsp;</td><td>${sigCell("chair")}&nbsp;</td><td>${esc(rdate)}</td></tr></table>
    <table style="border:0;margin-top:8pt;"><tr>${qr ? `<td style="border:0;width:70pt;padding-left:0;">${qr.replace("<svg ", '<svg width="64" height="64" ')}</td>` : ""}
      <td style="border:0;"><p class="note">Check code <b>${esc(cardCode(r))}</b>. This receipt is evidence of registration and verification only. It does not by itself confer ownership of, or a right to, any land or benefit, and
        is valid only while the member's verification on the register remains <i>Verified</i>.</p></td></tr></table>`;
}
const receiptDoc = (r, withQr) => permitDocShell("Registration & Verification Receipt", `${DATA.cpa.name || ""}${DATA.cpa.reg ? " · " + DATA.cpa.reg : ""}`, receiptBody(r, withQr),
  "Issued by the association from its Master Beneficiary Register. Prepared with CPA360™.");
function openReceipt(r) {
  if (!canIssueReceipt(r)) { toast("A receipt can only be issued once the member's verification is “Verified”.", true); return; }
  const { scrim } = govModal("Receipt — " + (r[1] || ""), `
    <p class="hint" style="margin:0 0 8px;">Receipt <b>${esc(receiptNo(r))}</b>. Print it, save it as a PDF, or download it as a Word document to hand to the member.</p>
    ${r[8] !== "Active" ? `<p class="mc-note">&#9888; This member's status is “${esc(r[8])}”, not Active.</p>` : ""}
    <iframe id="rc-frame" sandbox title="Receipt preview" style="width:100%;height:430px;border:1px solid var(--border);border-radius:8px;background:#fff;"></iframe>`,
    `<button class="btn" data-act="close" type="button">Close</button>
     <button class="btn" data-rc="wa" type="button">Send via WhatsApp</button>
     <button class="btn" data-rc="word" type="button">Download Word</button>
     <button class="btn primary" data-rc="print" type="button">Print / PDF</button>`, 760);
  scrim.querySelector('[data-rc="wa"]').onclick = () => sendDocsWhatsApp(r, { card: false, receipt: true });
  scrim.querySelector("#rc-frame").srcdoc = receiptDoc(r, true);
  scrim.querySelector('[data-rc="word"]').onclick = () => downloadFile(`Receipt-${govSafe(r[0] || r[1])}.doc`, receiptDoc(r, false), "application/msword");
  scrim.querySelector('[data-rc="print"]').onclick = () => {
    const url = URL.createObjectURL(new Blob([receiptDoc(r, true)], { type: "text/html" }));
    const w = window.open(url, "_blank");
    if (!w) { toast("Please allow pop-ups to print the receipt.", true); URL.revokeObjectURL(url); return; }
    w.opener = null;
    w.addEventListener("load", () => { setTimeout(() => { try { w.print(); } catch (e) {} }, 400); setTimeout(() => URL.revokeObjectURL(url), 60000); });
  };
}
const offerReceipt = (r) => setTimeout(() => { if (canIssueReceipt(r)) openReceipt(r); }, 200);

/* ---- send a member's documents by WhatsApp ----
   WhatsApp has no way to attach a file from a link (wa.me carries text only), so there are two
   honest routes, both with a person pressing Send:
     · Share — on a phone/tablet the device's share sheet takes the image files straight into a
       WhatsApp chat (navigator.share with files).
     · Chat + download — opens the member's WhatsApp chat with a ready message and saves the files
       so they can be attached with the paperclip (the desktop route).
   Documents: the membership card (front/back, as PNG) and the verification receipt (as PNG). */
async function receiptPng(r) {
  const W = 794;
  const css = permitDocCss().replace(/body\{[^}]*\}/, ".rcp{font-family:Calibri,'Segoe UI',Arial,sans-serif;font-size:11pt;color:#1f1f1f;line-height:1.45;padding:83px 76px;box-sizing:border-box;background:#fff;}");
  const html = receiptDoc(r, true);
  // measure the page's real height in a hidden, script-less frame so the picture isn't cropped
  const H = await new Promise((res) => {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-same-origin"); f.style.cssText = `position:fixed;left:-10000px;top:0;width:${W}px;height:400px;border:0;`;
    f.onload = () => { const h = f.contentDocument.documentElement.scrollHeight; f.remove(); res(Math.max(600, h + 48)); };
    f.srcdoc = html; document.body.appendChild(f);
    setTimeout(() => { if (f.isConnected) { f.remove(); res(1123); } }, 4000);
  });
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const holder = document.createElement("div");
  holder.innerHTML = `<div class="rcp" style="width:${W}px;min-height:${H}px;">${parsed.body.innerHTML}</div>`;
  const xhtml = new XMLSerializer().serializeToString(holder.firstElementChild);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</style>${xhtml}</div></foreignObject></svg>`;
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("render failed")); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); });
  const k = 2, c = document.createElement("canvas");
  c.width = W * k; c.height = H * k;
  const cx = c.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("export failed"))), "image/png"));
}
function saveBlobAs(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function sendDocsWhatsApp(r, opts) {
  opts = opts || {};
  const pf = cardPrefs(), canRc = canIssueReceipt(r), declined = r[13] === true;
  const first = (String(r[1] || "").trim().split(/\s+/)[0] || "").toLowerCase().replace(/(^|[-'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) || "member";
  const num0 = waNumber(r[6]);
  const { scrim } = govModal("Send documents on WhatsApp — " + (r[1] || ""), `
    <p class="hint" style="margin:0 0 8px;">WhatsApp can't attach a file from a link, so a person finishes the send: on a phone or tablet use <b>Share files</b> and pick the chat; on a computer use <b>Open chat &amp; save files</b>, then attach the saved pictures with the paperclip.</p>
    ${declined ? `<p class="mc-note">&#9888; This member has asked not to receive WhatsApp messages from the CPA. Only continue if they requested these documents.</p>` : ""}
    <div class="field"><label for="sw-num">WhatsApp number</label><input id="sw-num" type="tel" value="${esc(num0 ? prettyCell(num0) : (r[6] || ""))}" placeholder="082 123 4567">
      <div class="hint" id="sw-numhint"></div></div>
    <div class="field"><label>Documents to send</label>
      <label class="cm-check"><input type="checkbox" id="sw-front"${opts.card === false ? "" : " checked"}> Membership card — front</label>
      <label class="cm-check"><input type="checkbox" id="sw-back"${opts.card === false ? "" : " checked"}> Membership card — back</label>
      <label class="cm-check"><input type="checkbox" id="sw-rc"${canRc ? "" : " disabled"}${canRc && opts.receipt ? " checked" : ""}> Verification receipt${canRc ? "" : " <span class=\"hint\">(available once the member is Verified)</span>"}</label></div>
    <div class="field"><label for="sw-msg">Message</label><textarea id="sw-msg" rows="3"></textarea></div>
    <div id="sw-status" class="hint" role="status"></div>`,
    `<button class="btn" data-act="close" type="button">Close</button>
     <button class="btn" id="sw-chat" type="button" disabled>Open chat &amp; save files</button>
     <button class="btn primary" id="sw-share" type="button" disabled>Share files</button>`, 560);
  const $s = (q) => scrim.querySelector(q);
  let files = [], seq = 0, dirty = false;
  const labelList = () => {
    const l = []; if ($s("#sw-front").checked || $s("#sw-back").checked) l.push("membership card"); if ($s("#sw-rc").checked) l.push("verification receipt");
    return l.join(" and ");
  };
  const defMsg = () => `Hello ${first}, ${DATA.cpa.name || "the association"} here. Please find your ${labelList() || "documents"} attached.`;
  const numNow = () => waNumber($s("#sw-num").value);
  const sync = () => {
    const n = numNow();
    $s("#sw-numhint").textContent = n ? "Will open " + prettyCell(n) : "Enter a valid South African cell number to open the chat (Share files doesn't need one).";
    const ready = files.length > 0;
    $s("#sw-chat").disabled = !ready || !n;
    $s("#sw-share").disabled = !ready || !(navigator.canShare && navigator.canShare({ files }));
    $s("#sw-share").title = $s("#sw-share").disabled && ready ? "Your browser can't share files directly — use “Open chat & save files”." : "";
  };
  async function prepare() {
    const my = ++seq; files = []; sync();
    if (!dirty) $s("#sw-msg").value = defMsg();
    const want = { front: $s("#sw-front").checked, back: $s("#sw-back").checked, rc: $s("#sw-rc").checked && canRc };
    if (!want.front && !want.back && !want.rc) { $s("#sw-status").textContent = "Tick at least one document."; return; }
    $s("#sw-status").textContent = "Preparing pictures…";
    try {
      const out = [], ref = govSafe(r[0] || r[1]);
      if (want.front || want.back) {
        ensureCardCss();
        const o = { style: opts.style || pf.style, valid: opts.valid || pf.valid,
          photoUrl: opts.photoUrl != null ? opts.photoUrl : await cardPhotoUrl(r), sigUrl: opts.sigUrl != null ? opts.sigUrl : await cardSigUrl(r) };
        if (want.front) out.push(new File([await cardPng(r, "front", o)], `Card-${ref}-front.png`, { type: "image/png" }));
        if (want.back) out.push(new File([await cardPng(r, "back", o)], `Card-${ref}-back.png`, { type: "image/png" }));
      }
      if (want.rc) out.push(new File([await receiptPng(r)], `Receipt-${ref}.png`, { type: "image/png" }));
      if (my !== seq) return;
      files = out; $s("#sw-status").textContent = `${out.length} picture${out.length === 1 ? "" : "s"} ready.`;
    } catch (e) { if (my === seq) $s("#sw-status").textContent = "Couldn't prepare the pictures: " + ((e && e.message) || e); }
    sync();
  }
  const record = async (how) => {
    try {   // keep Communication → History complete: one entry per member documents were sent to
      const m = await repo.createCommMessage(orgId, { title: `Documents sent to ${r[1] || "member"}`, body: `${labelList() || "documents"} — ${how}`, kind: "documents", channel: "whatsapp_manual", audience: { member: r[0] || "" }, recipientCount: 1 });
      await repo.logCommOpened(orgId, m.id, { beneficiary_id: r._id || null, name: r[1], phone: numNow() });
    } catch (e) { /* history is a convenience; the send itself already happened */ }
  };
  $s("#sw-msg").oninput = () => { dirty = true; };
  ["#sw-front", "#sw-back", "#sw-rc"].forEach((q) => ($s(q).onchange = prepare));
  $s("#sw-num").oninput = sync;
  $s("#sw-share").onclick = async () => {
    try { await navigator.share({ files, text: $s("#sw-msg").value }); await record("shared from the device"); toast("Shared — choose the WhatsApp chat to send."); }
    catch (e) { if (e && e.name !== "AbortError") $s("#sw-status").textContent = "Couldn't share: " + ((e && e.message) || e); }
  };
  $s("#sw-chat").onclick = async () => {
    window.open(`https://wa.me/${numNow()}?text=${encodeURIComponent($s("#sw-msg").value)}`, "_blank", "noopener");
    files.forEach((f) => saveBlobAs(f, f.name));
    $s("#sw-status").textContent = "WhatsApp opened and the pictures were saved — attach them with the paperclip, then press Send.";
    await record("chat opened, pictures saved");
  };
  prepare();
}

/* ---- beneficiary self-service status check (status.html → member-status Edge Function) ----
   One public link per CPA. A beneficiary opens it on their phone, types their ID number (or member
   number + surname) and sees whether they are Verified, their household's progress and what to do next.
   Staff share it to community WhatsApp groups (message or QR poster), or send a member their own copy
   with the member number filled in. Nothing about a member is in the link itself. */
const statusPageUrl = (ref) => new URL("status.html", location.href.replace(/[#?].*$/, "")).href + "#o=" + orgId + (ref ? "&r=" + encodeURIComponent(ref) : "");
function openStatusChecker() {
  const url = statusPageUrl(), cpa = DATA.cpa.name || "our CPA";
  const text = `*${cpa} — check your verification status*\n\nAre you on the beneficiary register, and are you verified? Check on your phone in one minute — you only need your ID number:\n${url}\n\nNot verified yet? Bring your ID (or birth certificate for children) to the next verification day. You can also check for your parents and grandparents.`;
  let qr = ""; try { qr = qrSvg(url, { dark: "#111", light: "#fff", quiet: 2 }); } catch (e) {}
  const { scrim } = govModal("Status check link — for beneficiaries' phones", `
    <p class="hint" style="margin:0 0 8px;">Beneficiaries open this link, type their <b>ID number</b> (or member number + surname) and see if they are <b>verified</b>, how far their household is, and what to do next. They only see their own record — the ID number isn't stored. Post it in the community WhatsApp groups, or print the QR code for the notice board.</p>
    <div class="field"><label for="sc-url">Link</label><input id="sc-url" type="text" readonly value="${esc(url)}"></div>
    <div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap;">
      <div id="sc-qr" style="width:150px;">${qr ? qr.replace("<svg ", '<svg width="150" height="150" style="border:1px solid var(--border);border-radius:6px;" ') : ""}</div>
      <div class="field" style="flex:1;min-width:220px;margin:0;"><label for="sc-msg">WhatsApp message</label><textarea id="sc-msg" rows="7" style="width:100%;">${esc(text)}</textarea></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
      <button class="btn primary" id="sc-wa" type="button" style="background:#25d366;border-color:#25d366;color:#06361a;">Share on WhatsApp</button>
      <button class="btn" id="sc-copy" type="button">Copy link</button>
      <button class="btn" id="sc-poster" type="button">Print QR poster</button>
      <button class="btn" id="sc-open" type="button">Try it</button>
    </div>
    <div class="hint" id="sc-stats" style="margin-top:10px;"></div>`,
    `<button class="btn" data-act="close" type="button">Close</button>`, 640);
  const $s = (q) => scrim.querySelector(q);
  $s("#sc-wa").onclick = () => window.open("https://wa.me/?text=" + encodeURIComponent($s("#sc-msg").value), "_blank", "noopener");
  $s("#sc-copy").onclick = async () => { try { await navigator.clipboard.writeText(url); toast("Link copied."); } catch (e) { $s("#sc-url").select(); toast("Select the link and copy it.", true); } };
  $s("#sc-open").onclick = () => window.open(url, "_blank", "noopener");
  $s("#sc-poster").onclick = () => {
    const w = window.open("", "_blank");
    if (!w) { toast("Allow pop-ups to print the poster.", true); return; }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Check your verification status</title><style>
      body{font-family:"Public Sans",Arial,sans-serif;text-align:center;color:#14203a;margin:0;padding:18mm 14mm;}
      h1{font-size:34pt;margin:0 0 6mm;color:#1c3a68;line-height:1.15;} h2{font-size:18pt;margin:0 0 10mm;font-weight:600;}
      .qr svg{width:110mm;height:110mm;} ol{text-align:left;display:inline-block;font-size:15pt;line-height:1.7;margin:10mm 0;}
      .u{font-family:monospace;font-size:10pt;word-break:break-all;color:#5d6980;} @page{size:A4;margin:0;}</style></head><body>
      <h1>Are you verified?</h1><h2>${esc(cpa)} — beneficiary register</h2>
      <div class="qr">${qr}</div>
      <ol><li>Point your phone camera at the code.</li><li>Type your ID number and surname.</li><li>See your status and what to do next.</li></ol>
      <p style="font-size:13pt;">Not verified yet? Bring your ID (or birth certificate for children) to the next verification day.</p>
      <p class="u">${esc(url)}</p></body></html>`);
    w.document.close(); setTimeout(() => { try { w.focus(); w.print(); } catch (e) {} }, 300);
  };
  repo.statusLookupStats(orgId).then((st) => {
    if (scrim.isConnected && st) $s("#sc-stats").textContent = st.total ? `Used ${st.total} time${st.total === 1 ? "" : "s"} in the last 7 days — ${st.found} found their record, ${st.total - st.found} couldn't be matched (they may need help at the office).` : "Not used yet in the last 7 days.";
  }).catch(() => {});
}
function sendStatusLink(r) {
  const n = waNumber(r[6]);
  const first = (String(r[1] || "").trim().split(/\s+/)[0] || "").toLowerCase().replace(/(^|[-'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  const text = `Hello${first ? " " + first : ""}, you can check your verification status on the ${DATA.cpa.name || "CPA"} beneficiary register here: ${statusPageUrl(r[0])}\n\nYour member number is ${r[0] || "(not yet assigned)"} — type your surname (or your ID number) to see your status. Please keep this number.`;
  if (!n) toast("No WhatsApp number on file — choose the contact in WhatsApp.", true);
  window.open(`https://wa.me/${n}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
}

/* ---- remote signing: the card holder signs on their own phone ----
   Staff create a private, single-use, expiring link (sign-request Edge Function → sign.html). It can
   be sent on WhatsApp (chat, or automatically through the Business number), copied, or shown as a
   QR code for a member who is standing next to you. The member confirms the last 4 digits of their
   ID, signs with a finger and the signature appears on the card by itself. */
const signPageUrl = (token) => new URL("sign.html", location.href.replace(/[#?].*$/, "")).href + "#t=" + token;
function requestSignatureModal(r, onSigned) {
  if (!r._id) { toast("Save the member first.", true); return; }
  const first = (String(r[1] || "").trim().split(/\s+/)[0] || "").toLowerCase().replace(/(^|[-'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) || "member";
  const num0 = waNumber(r[6]);
  const { scrim } = govModal("Ask " + first + " to sign remotely", `
    <p class="hint" style="margin:0 0 8px;">Creates a <b>private link</b> that works once. ${esc(first)} opens it on their own phone, confirms the last 4 digits of their ID, signs with a finger, and the signature appears on the card automatically. Creating a new link cancels any older one.</p>
    <div class="field"><label for="rs-num">WhatsApp number</label><input id="rs-num" type="tel" value="${esc(num0 ? prettyCell(num0) : (r[6] || ""))}" placeholder="082 123 4567"></div>
    <div class="field"><label for="rs-ttl">Link stays valid for</label><select id="rs-ttl"><option value="24">24 hours</option><option value="72" selected>3 days</option><option value="168">7 days</option></select></div>
    <div id="rs-link" hidden>
      <div class="field"><label>Signing link</label><input id="rs-url" type="text" readonly></div>
      <div style="display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap;">
        <div id="rs-qr" style="width:132px;"></div>
        <div style="flex:1;min-width:200px;display:flex;flex-direction:column;gap:8px;">
          <button class="btn primary" id="rs-wa" type="button">Send on WhatsApp</button>
          <button class="btn" id="rs-api" type="button" hidden>Send via WhatsApp Business</button>
          <button class="btn" id="rs-copy" type="button">Copy link</button>
          <span class="hint">Standing next to the member? Let them scan the QR code with their phone camera.</span>
        </div></div>
    </div>
    <div id="rs-msg" class="hint" role="status" style="margin-top:8px;"></div>
    <div id="rs-hist" style="margin-top:10px;"></div>`,
    `<button class="btn" data-act="close" type="button">Close</button><button class="btn primary" id="rs-go" type="button">Create signing link</button>`, 560);
  const $s = (q) => scrim.querySelector(q);
  let current = null, timer = null, signedSeen = false;
  const numNow = () => waNumber($s("#rs-num").value);
  const statusPill = (s) => pill(esc(s === "signed" ? "Signed" : s === "pending" ? "Waiting" : s === "expired" ? "Expired" : "Cancelled"), s === "signed" ? "good" : s === "pending" ? "warning" : "neutral");
  async function refresh() {
    if (!scrim.isConnected) { clearInterval(timer); return; }
    try {
      const list = await repo.listSignatureRequests(r._id);
      $s("#rs-hist").innerHTML = list.length ? `<div class="hint" style="margin-bottom:4px;">Recent requests</div>` + list.map((x) => {
        const live = x.status === "pending" && new Date(x.expires_at) > new Date();
        const st = x.status === "pending" && !live ? "expired" : x.status;
        return `<div style="display:flex;gap:8px;align-items:center;padding:4px 0;border-top:1px solid var(--border);">${statusPill(st)}
          <span class="hint" style="flex:1;">${esc(fmtDay(x.created_at.slice(0, 10)))}${x.signed_at ? " · signed " + esc(new Date(x.signed_at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })) : ""}</span>
          ${live ? `<button type="button" class="btn small" data-rs-revoke="${esc(x.id)}">Cancel link</button>` : ""}</div>`;
      }).join("") : "";
      scrim.querySelectorAll("[data-rs-revoke]").forEach((b) => (b.onclick = async () => {
        try { await repo.signRequest({ action: "revoke", org_id: orgId, request_id: b.dataset.rsRevoke }); refresh(); } catch (e) { toast("Couldn't cancel: " + ((e && e.message) || e), true); }
      }));
      if (current && !signedSeen && list.some((x) => x.id === current.id && x.status === "signed")) {
        signedSeen = true; clearInterval(timer);
        $s("#rs-msg").innerHTML = `<b style="color:var(--status-good);">&#10003; ${esc(first)} has signed.</b> The signature is now on the card.`;
        $s("#rs-link").hidden = true;
        toast(first + " signed their card."); if (onSigned) onSigned();
      }
    } catch (e) { /* offline blip — the next poll will retry */ }
  }
  refresh();
  $s("#rs-go").onclick = async () => {
    const b = $s("#rs-go"); b.disabled = true; $s("#rs-msg").textContent = "Creating a private link…";
    try {
      const out = await repo.signRequest({ action: "create", org_id: orgId, beneficiary_id: r._id, ttl_hours: +$s("#rs-ttl").value });
      current = { id: out.id, url: signPageUrl(out.token), expires: out.expires_at }; signedSeen = false;
      $s("#rs-url").value = current.url; $s("#rs-link").hidden = false;
      let qr = ""; try { qr = qrSvg(current.url, { dark: "#111", light: "#fff", quiet: 2 }); } catch (e) {}
      $s("#rs-qr").innerHTML = qr ? qr.replace("<svg ", '<svg width="132" height="132" style="border:1px solid var(--border);border-radius:6px;" ') : "";
      $s("#rs-msg").textContent = out.needs_id_check ? "Link ready. The member will be asked for the last 4 digits of their ID." : "Link ready. (No ID on file, so no ID check will be asked.)";
      b.textContent = "Create a new link"; b.disabled = false;
      clearInterval(timer); timer = setInterval(refresh, 5000); refresh();
      repo.whatsappConnected(orgId).then((ok) => { if (ok && scrim.isConnected) $s("#rs-api").hidden = false; }).catch(() => {});
    } catch (e) { $s("#rs-msg").textContent = "Couldn't create the link: " + ((e && e.message) || e); b.disabled = false; }
  };
  const until = () => new Date(current.expires).toLocaleDateString("en-ZA", { day: "numeric", month: "long" });
  $s("#rs-copy").onclick = async () => { try { await navigator.clipboard.writeText(current.url); toast("Link copied."); } catch (e) { $s("#rs-url").select(); toast("Select the link and copy it.", true); } };
  $s("#rs-wa").onclick = () => {
    const n = numNow();
    if (!n) { $s("#rs-msg").textContent = "Enter a valid South African cell number first (or copy the link)."; return; }
    const text = `Hello ${first}, ${DATA.cpa.name || "your CPA"} needs your signature for your membership card. Please open this private link on your phone, check your name and sign with your finger: ${current.url}\n\nIt works once and is valid until ${until()}. Please don't share it.`;
    window.open(`https://wa.me/${n}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };
  $s("#rs-api").onclick = async () => {
    const n = numNow();
    if (!n) { $s("#rs-msg").textContent = "Enter a valid South African cell number first."; return; }
    const b = $s("#rs-api"); b.disabled = true; $s("#rs-msg").textContent = "Sending through your WhatsApp Business number…";
    try {
      const body = `Please sign your membership card on your phone: ${current.url} (works once, valid until ${until()}). Please don't share this link.`;
      const m = await repo.createCommMessage(orgId, { title: `Signature request — ${r[1] || "member"}`, body, kind: "signature", channel: "whatsapp_api", audience: { member: r[0] || "" }, recipientCount: 1 });
      const res = await repo.whatsappSend({ org_id: orgId, message_id: m.id, mode: "template", body, recipients: [{ beneficiary_id: r._id, name: r[1], phone: n }] });
      $s("#rs-msg").textContent = res.sent ? "Sent on WhatsApp. This window updates when they have signed." : "Not sent: " + (((res.results || [])[0] || {}).error || "unknown error");
    } catch (e) { $s("#rs-msg").textContent = "Not sent: " + ((e && e.message) || e); }
    b.disabled = false;
  };
}

function editBeneficiaryRow(r, after) {
  const cfg = BENE_EDITORS.register();
  const was = r[9];
  openModal("Edit member — " + (r[1] || "(no name)"), cfg.fields(r), (o) => {
    cfg.write(r, o);
    if (after) after();
    renderCurrent();
    const p = commit(cfg.section);
    if (after) p.then(after);
    if (was !== "Verified" && r[9] === "Verified") offerReceipt(r);
  });
}
function printCardsDialog(rows, title) {
  const pf = cardPrefs();
  openModal(title, [
    { key: "i", label: `${rows.length} card${rows.length === 1 ? "" : "s"}`, type: "info", value: "Each card prints front and back side by side — four per A4 page. Check the preview in the browser's print window, then print or save as PDF." },
    { key: "style", label: "Card style", type: "select", options: CARD_STYLES.map((s) => s[1]), value: (CARD_STYLES.find((s) => s[0] === pf.style) || CARD_STYLES[0])[1] },
    { key: "valid", label: "Valid until", type: "date", value: pf.valid },
  ], (o) => {
    const style = (CARD_STYLES.find((s) => s[1] === o.style) || CARD_STYLES[0])[0];
    saveCardPrefs({ style, valid: o.valid || pf.valid });
    printMemberCards(rows, { style, valid: o.valid || pf.valid });
  }, "Open print view");
}
function openMemberCard(startIdx, navIdx) {
  ensureCardCss();
  const reg = () => DATA.beneficiaryCentre.register;
  let pos = Math.max(0, navIdx.indexOf(startIdx));
  const pf = cardPrefs();
  let style = pf.style, valid = pf.valid, photoUrl = "", sigUrl = "", seq = 0;
  const row = () => reg()[navIdx[pos]];
  const { scrim, close } = govModal("Membership card", `
    <div class="mc-stage"><div class="mc-side"><div class="mc-lbl">Front</div><div id="mcf"></div></div><div class="mc-side"><div class="mc-lbl">Back</div><div id="mcb"></div></div></div>
    <div id="mc-warn"></div>
    <div class="mc-ctl">
      <span class="mc-lbl" style="margin:0;">Style</span>${CARD_STYLES.map((s) => `<button type="button" class="btn small" data-mc-style="${s[0]}">${s[1]}</button>`).join("")}
      <span class="mc-lbl" style="margin:0 0 0 8px;">Valid until</span><input type="date" id="mc-valid" class="mc-date" value="${esc(valid)}">
    </div>
    <div class="mc-ctl" style="margin-top:8px;">
      <span class="mc-lbl" style="margin:0;">ODI / household</span><select id="mc-odi" class="mc-date" style="max-width:260px;"${CAN_EDIT ? "" : " disabled"}></select>
      <span class="mc-lbl" style="margin:0 0 0 8px;">Position</span><select id="mc-role" class="mc-date"${CAN_EDIT ? "" : " disabled"}></select>
      <button type="button" class="btn small" id="mc-open-hh" title="Open this household in the ODI register">View in ODI register</button>
    </div>
    <div class="mc-ctl" style="margin-top:8px;">
      <span class="mc-lbl" style="margin:0;">Save as image</span>
      <button type="button" class="btn small" id="mc-img-front">Front (PNG)</button><button type="button" class="btn small" id="mc-img-back">Back (PNG)</button>
      <span class="mc-lbl" style="margin:0 0 0 8px;">Receipt</span><button type="button" class="btn small" id="mc-receipt">Registration receipt</button>
      <button type="button" class="btn small" id="mc-docs">ID &amp; documents</button>
      <button type="button" class="btn small" id="mc-wa" title="Send this card (and the receipt) to the member on WhatsApp">Send via WhatsApp</button>
      <button type="button" class="btn small" id="mc-status" title="Send the member a link to check their verification status on their phone">Send status link</button>
    </div>
    ${CAN_EDIT ? `<div class="mc-ctl" style="margin-top:8px;"><label class="btn small" style="cursor:pointer;">Upload photo<input type="file" id="mc-file" accept="image/*" hidden></label>
      <button type="button" class="btn small" id="mc-rm-photo" hidden>Remove photo</button><span class="hint" id="mc-msg"></span></div>
    <div class="mc-ctl" style="margin-top:8px;"><span class="mc-lbl" style="margin:0;">Holder's signature</span>
      <button type="button" class="btn small primary" id="mc-sig-draw">Draw signature</button>
      <label class="btn small" style="cursor:pointer;">Attach signature image<input type="file" id="mc-sig-file" accept="image/*" hidden></label>
      <button type="button" class="btn small" id="mc-sig-remote" title="Send the member a private link to sign on their own phone">Request signature remotely</button>
      <button type="button" class="btn small" id="mc-rm-sig" hidden>Remove signature</button><span class="hint" id="mc-sig-msg"></span></div>` : ""}`,
    `<span class="hint" id="mc-pos" style="margin-right:auto;"></span>
     <button class="btn" data-mc="prev" type="button">&lsaquo; Prev</button><button class="btn" data-mc="next" type="button">Next &rsaquo;</button>
     ${CAN_EDIT ? '<button class="btn" data-mc="edit" type="button">Edit member</button>' : ""}
     <button class="btn" data-act="close" type="button">Close</button>
     <button class="btn primary" data-mc="print" type="button">Print card</button>`, 780);
  const $q = (s) => scrim.querySelector(s);
  async function paint() {
    const r = row(), my = ++seq;
    $q("#mcf").innerHTML = cardFrontHtml(r, { style, valid, photoUrl });
    $q("#mcb").innerHTML = cardBackHtml(r, { style, valid, sigUrl: "" });
    $q("#mc-warn").innerHTML = cardIssues(r).map((w) => `<p class="mc-note">&#9888; ${esc(w)}</p>`).join("");
    $q("#mc-pos").textContent = `${pos + 1} of ${navIdx.length}`;
    const hc = hhChoices(r[5]);
    $q("#mc-odi").innerHTML = hc.options.map((o) => `<option value="${esc(o)}"${o === hc.current ? " selected" : ""}>${esc(o || "— not linked —")}</option>`).join("");
    $q("#mc-role").innerHTML = HOUSEHOLD_ROLES.map((o) => `<option value="${esc(o)}"${o === (r[11] || "") ? " selected" : ""}>${esc(o || "— none —")}</option>`).join("");
    $q("#mc-open-hh").hidden = !householdOf(r[5]);
    const rc = $q("#mc-receipt"), okR = canIssueReceipt(r);
    rc.disabled = !okR; rc.style.opacity = okR ? "" : ".5";
    rc.title = okR ? "Issue a registration & verification receipt for this member" : "Available only once the member's verification is “Verified”";
    $q('[data-mc="prev"]').disabled = pos === 0; $q('[data-mc="next"]').disabled = pos === navIdx.length - 1;
    scrim.querySelectorAll("[data-mc-style]").forEach((b) => b.classList.toggle("active", b.dataset.mcStyle === style));
    const rm = $q("#mc-rm-photo"), rms = $q("#mc-rm-sig");
    if (rm) rm.hidden = true;
    if (rms) rms.hidden = true;
    photoUrl = ""; sigUrl = "";
    const [u, s] = await Promise.all([cardPhotoUrl(r), cardSigUrl(r)]);
    if (my !== seq) return;
    photoUrl = u; sigUrl = s;
    $q("#mcf").innerHTML = cardFrontHtml(r, { style, valid, photoUrl });
    $q("#mcb").innerHTML = cardBackHtml(r, { style, valid, sigUrl });
    if (rm) rm.hidden = !u;
    if (rms) rms.hidden = !s;
  }
  scrim.querySelectorAll("[data-mc-style]").forEach((b) => (b.onclick = () => { style = b.dataset.mcStyle; saveCardPrefs({ style, valid }); paint(); }));
  $q("#mc-valid").onchange = (e) => { valid = e.target.value || valid; saveCardPrefs({ style, valid }); paint(); };
  $q("#mc-odi").onchange = (e) => {
    const r = row();
    r[5] = refFromHhLabel(e.target.value);
    if (!r[11]) r[11] = inferHouseholdRole(householdOf(r[5]), r[1]);
    paint(); commit("beneficiaries");
  };
  $q("#mc-role").onchange = (e) => { const r = row(); r[11] = e.target.value; paint(); commit("beneficiaries"); };
  $q("#mc-open-hh").onclick = () => { const ref = row()[5]; close(); gotoHousehold(ref); };
  $q("#mc-img-front").onclick = () => downloadCardImage(row(), "front", { style, valid, photoUrl });
  $q("#mc-img-back").onclick = () => downloadCardImage(row(), "back", { style, valid, sigUrl });
  $q("#mc-receipt").onclick = () => openReceipt(row());
  $q("#mc-docs").onclick = () => openMemberDocs(row());
  $q("#mc-wa").onclick = () => sendDocsWhatsApp(row(), { style, valid, photoUrl, sigUrl, receipt: canIssueReceipt(row()) });
  $q("#mc-status").onclick = () => sendStatusLink(row());
  $q('[data-mc="prev"]').onclick = () => { if (pos > 0) { pos--; paint(); } };
  $q('[data-mc="next"]').onclick = () => { if (pos < navIdx.length - 1) { pos++; paint(); } };
  $q('[data-mc="print"]').onclick = () => printMemberCards([row()], { style, valid, photoUrl, sigUrl });
  const ed = $q('[data-mc="edit"]');
  if (ed) ed.onclick = () => editBeneficiaryRow(row(), () => paint());
  const fi = $q("#mc-file");
  if (fi) fi.onchange = async () => {
    const f = fi.files[0]; fi.value = "";
    if (!f) return;
    const r = row(), msg = $q("#mc-msg");
    if (!r._id) { msg.textContent = "Save the member first."; return; }
    msg.textContent = "Uploading…";
    try {
      const img = await resizeMemberPhoto(f);
      const doc = await repo.uploadDoc(orgId, "member-photo", r._id, img);
      bumpDocCount("member-photo", r._id, 1);
      for (const d of await repo.listDocs(orgId, "member-photo", r._id)) {
        if (d.id !== doc.id) { await repo.deleteDoc(d); bumpDocCount("member-photo", r._id, -1); }
      }
      msg.textContent = "Photo saved."; paint();
    } catch (e) { msg.textContent = "Couldn't use that photo (" + (e.message || e) + "). Try a JPG or PNG."; }
  };
  /* holder's signature: draw it live, or attach a photo/scan (background is made transparent) */
  const sigMsg = $q("#mc-sig-msg");
  const storeSig = async (r, blob) => { await saveHolderSignature(r, blob); paint(); };
  const sd = $q("#mc-sig-draw");
  if (sd) sd.onclick = () => {
    const r = row();
    if (!r._id) { sigMsg.textContent = "Save the member first."; return; }
    sigMsg.textContent = "";
    drawSignatureModal({ title: "Card holder's signature", who: r[1], onSave: async (blob) => { await storeSig(r, blob); sigMsg.textContent = "Signature saved."; } });
  };
  const sr = $q("#mc-sig-remote");
  if (sr) sr.onclick = () => requestSignatureModal(row(), () => paint());
  const sf = $q("#mc-sig-file");
  if (sf) sf.onchange = async () => {
    const f = sf.files[0]; sf.value = "";
    if (!f) return;
    const r = row();
    if (!r._id) { sigMsg.textContent = "Save the member first."; return; }
    sigMsg.textContent = "Uploading…";
    try {
      const png = await processSignatureImage(f);
      await storeSig(r, await (await fetch(png)).blob());
      sigMsg.textContent = "Signature saved.";
    } catch (e) { sigMsg.textContent = (e && e.message) || "Couldn't use that picture — try a PNG or JPG of the signature on plain paper."; }
  };
  const rms2 = $q("#mc-rm-sig");
  if (rms2) rms2.onclick = () => confirmModal("Remove this member's signature from the card?", async () => {
    const r = row();
    try {
      for (const d of await repo.listDocs(orgId, "member-signature", r._id)) { await repo.deleteDoc(d); bumpDocCount("member-signature", r._id, -1); }
      sigMsg.textContent = ""; paint();
    } catch (e) { toast("Couldn't remove: " + (e.message || e), true); }
  });
  const rmb = $q("#mc-rm-photo");
  if (rmb) rmb.onclick = () => confirmModal("Remove this member's photo?", async () => {
    const r = row();
    try {
      for (const d of await repo.listDocs(orgId, "member-photo", r._id)) { await repo.deleteDoc(d); bumpDocCount("member-photo", r._id, -1); }
      paint();
    } catch (e) { toast("Couldn't remove: " + (e.message || e), true); }
  });
  paint();
}
/* ---- member documents (ID copy + supporting papers) ----
   Stored in the CPA's private document store, one section per document type so the register can
   show at a glance who has no ID on file. Required: ID document. */
const MEMBER_DOC_TYPES = [
  { section: "member-id", label: "ID document (certified copy)", required: true },
  { section: "member-residence", label: "Proof of residence" },
  { section: "member-form", label: "Membership / application form" },
  { section: "member-civil", label: "Birth, marriage or death certificate" },
  { section: "member-other", label: "Other supporting document" },
];
const memberDocTotal = (id) => MEMBER_DOC_TYPES.reduce((s, t) => s + docCount(t.section, id), 0);
const memberHasId = (r) => docCount("member-id", r._id) > 0;
async function openMemberDocs(r) {
  if (!r._id) { toast("This member isn't saved yet — wait a moment, then add documents.", true); return; }
  const { scrim } = govModal("Documents — " + (r[1] || "member"), `
    <p class="hint" style="margin:0 0 10px;">${esc(r[1] || "")}${r[0] ? " · " + esc(r[0]) : ""}. Certified ID copies and supporting papers are stored privately and are visible only to this CPA's members.</p>
    <div id="md-list">${stateHtml("loading", "Loading…")}</div>
    ${CAN_EDIT ? `<div class="mc-ctl" style="margin-top:12px;">
      <select id="md-type" class="mc-date">${MEMBER_DOC_TYPES.map((t) => `<option value="${t.section}">${esc(t.label)}</option>`).join("")}</select>
      <label class="btn primary small" style="cursor:pointer;">Upload file(s)<input type="file" id="md-file" multiple hidden accept="application/pdf,image/*,.doc,.docx"></label>
      <span class="hint" id="md-msg"></span></div>
      <p class="hint" style="margin:6px 0 0;">PDF, photo or Word, up to 25 MB each.</p>` : ""}`, undefined, 640);
  const listEl = scrim.querySelector("#md-list"), msg = scrim.querySelector("#md-msg");
  async function refresh() {
    try {
      const groups = await Promise.all(MEMBER_DOC_TYPES.map(async (t) => ({ t, docs: await repo.listDocs(orgId, t.section, r._id) })));
      listEl.innerHTML = groups.map(({ t, docs }) => `
        <div style="margin-bottom:12px;">
          <div style="display:flex;align-items:center;gap:8px;font-size:12.5px;"><b>${esc(t.label)}</b>
            ${docs.length ? pill(`${docs.length} on file`, "good") : t.required ? pill("Missing", "critical") : '<span class="hint">none</span>'}</div>
          ${docs.map((d) => `<div class="le-row"><span title="${esc(d.name)}">${esc(d.name)} <span style="color:var(--ink-muted);">${esc(fmtBytes(d.size))}${d.uploaded_at ? " · " + esc(fmtDay(String(d.uploaded_at).slice(0, 10))) : ""}</span></span>
            <span style="display:flex;gap:4px;"><button type="button" class="btn small" data-md-view="${d.id}">View</button>
              <button type="button" class="btn small" data-md-dl="${d.id}">Download</button>
              ${CAN_EDIT ? `<button type="button" class="btn small" data-md-rm="${d.id}" style="color:var(--status-critical);">Delete</button>` : ""}</span></div>`).join("")}
        </div>`).join("");
      const find = (id) => groups.flatMap((g) => g.docs).find((x) => x.id === id);
      listEl.querySelectorAll("[data-md-view]").forEach((b) => (b.onclick = async () => {
        try { window.open(await repo.docPreviewUrl(find(b.dataset.mdView).path), "_blank", "noopener"); } catch (e) { toast("Couldn't open the file", true); }
      }));
      listEl.querySelectorAll("[data-md-dl]").forEach((b) => (b.onclick = async () => {
        try { window.open(await repo.docUrl(find(b.dataset.mdDl).path), "_blank", "noopener"); } catch (e) { toast("Couldn't download the file", true); }
      }));
      listEl.querySelectorAll("[data-md-rm]").forEach((b) => (b.onclick = () => {
        const d = find(b.dataset.mdRm), t = groups.find((g) => g.docs.includes(d)).t;
        confirmModal(`Delete “${d.name}”?`, async () => {
          try { await repo.deleteDoc(d); bumpDocCount(t.section, r._id, -1); refresh(); renderCurrent(); if (onChange) onChange(); }
          catch (e) { toast("Couldn't delete: " + (e.message || e), true); }
        });
      }));
    } catch (e) { listEl.innerHTML = stateHtml("error", "Couldn't load documents. " + (e.message || e)); }
  }
  refresh();
  const fi = scrim.querySelector("#md-file");
  if (fi) fi.onchange = async () => {
    const files = [...fi.files], sec = scrim.querySelector("#md-type").value;
    fi.value = "";
    let done = 0;
    for (const f of files) {
      if (!/\.(pdf|jpe?g|png|heic|webp|gif|docx?)$/i.test(f.name) && !/^(image\/|application\/(pdf|msword|vnd\.openxmlformats))/.test(f.type)) { msg.textContent = `“${f.name}” isn't a PDF, photo or Word file.`; continue; }
      if (f.size > 25 * 1048576) { msg.textContent = `“${f.name}” is over 25 MB.`; continue; }
      msg.textContent = `Uploading ${done + 1} of ${files.length}…`;
      try { await repo.uploadDoc(orgId, sec, r._id, f); bumpDocCount(sec, r._id, 1); done++; }
      catch (e) { msg.textContent = "Failed: " + (e.message || e); }
    }
    if (done) { msg.textContent = `${done} file${done > 1 ? "s" : ""} uploaded.`; refresh(); renderCurrent(); if (onChange) onChange(); }
  };
}
function beneActionsHtml(r, idx) {
  const nDocs = memberDocTotal(r._id), noId = !memberHasId(r);
  return `<span style="display:inline-flex;gap:2px;align-items:center;">
    ${CAN_EDIT ? `<span class="row-actions"><button type="button" data-bene-edit="${idx}" title="Edit member" aria-label="Edit ${esc(r[1])}">${PENCIL}</button></span>` : ""}
    <button type="button" class="doc-chip${noId ? " missing" : ""}" data-bene-docs="${idx}" title="Documents — ${noId ? "no ID on file" : nDocs + " on file"}" aria-label="Documents for ${esc(r[1])}${noId ? ", ID missing" : ""}">${CLIP}${nDocs ? `<span>${nDocs}</span>` : ""}</button>
    <button type="button" class="doc-chip" data-bene-card="${idx}" title="Membership card — view, edit &amp; print" aria-label="Membership card for ${esc(r[1])}">${IDCARD}</button>
    ${canIssueReceipt(r) ? `<button type="button" class="doc-chip" data-bene-receipt="${idx}" title="Registration &amp; verification receipt" aria-label="Receipt for ${esc(r[1])}">${RECEIPT_ICON}</button>` : ""}</span>`;
}
/* ============ Birthdays (Beneficiaries → Birthdays) ============
   Reminds the team of member birthdays and opens a pre-written WhatsApp message to the member.
   Principles: nothing is ever sent automatically (a person taps Send in WhatsApp — no API, no cost,
   no secrets); only Active, adult members who haven't opted out; a 29 Feb birthday is observed on
   28 Feb in non-leap years; one wish per member per year is recorded (bene_wishes) so the team
   doesn't double-send and the reminder clears; the message text is never stored. */
const parseIso = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };
const isLeap = (y) => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
function birthInfo(r, today = new Date()) {
  const p = parseIso(r[3]);
  if (!p || p.m < 1 || p.m > 12 || p.d < 1 || p.d > 31 || p.y < 1900) return null;
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const on = (y) => new Date(y, p.m - 1, p.m === 2 && p.d === 29 && !isLeap(y) ? 28 : p.d);
  let dt = on(t0.getFullYear());
  if (dt < t0) dt = on(t0.getFullYear() + 1);
  const turns = dt.getFullYear() - p.y;
  if (turns < 0 || turns > 120) return null;
  return { date: dt, days: Math.round((dt - t0) / 86400000), turns };
}
const wishThisYear = (r) => (DATA.wishes || []).find((w) => w.beneficiary_id === r._id && w.year === new Date().getFullYear());
/* Free-text "Contact" → a WhatsApp-ready South African mobile number (27XXXXXXXXX), or "". */
function waNumber(contact) {
  for (const part of String(contact || "").split(/[\/,;]|\bor\b|\band\b/i)) {
    let s = part.replace(/[^\d+]/g, "");
    if (s.startsWith("+")) s = s.slice(1);
    if (s.startsWith("0027")) s = s.slice(2);
    if (/^0[678]\d{8}$/.test(s)) return "27" + s.slice(1);
    if (/^27[678]\d{8}$/.test(s)) return s;
  }
  return "";
}
const prettyCell = (n) => (n ? `+${n.slice(0, 2)} ${n.slice(2, 4)} ${n.slice(4, 7)} ${n.slice(7)}` : "");
/* South African ID → birth date (YYMMDD at the start). Used only to fill an empty birth date when a
   full 13-digit ID is typed or imported; the ID itself is still stored masked. Luhn-checked. */
function dobFromSaId(raw) {
  const id = String(raw || "").replace(/\D/g, "");
  if (id.length !== 13) return "";
  let sum = 0;
  for (let i = 0; i < 13; i++) { let d = +id[12 - i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } sum += d; }
  if (sum % 10 !== 0) return "";
  const yy = +id.slice(0, 2), mm = +id.slice(2, 4), dd = +id.slice(4, 6);
  const y = yy <= new Date().getFullYear() % 100 ? 2000 + yy : 1900 + yy;
  const dt = new Date(y, mm - 1, dd);
  if (dt.getFullYear() !== y || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return "";
  return `${y}-${pad2(mm)}-${pad2(dd)}`;
}
const DEFAULT_WISH = "Happy birthday, {name}! Everyone at {cpa} wishes you good health and a wonderful year ahead. — The Committee";
const wishTemplate = () => { try { return localStorage.getItem("cpa360.bday.msg." + orgId) || DEFAULT_WISH; } catch (e) { return DEFAULT_WISH; } };
function wishMessage(r, info) {
  const full = String(r[1] || "").trim().replace(/\s+/g, " ");
  const first = (full.split(" ")[0] || "").toLowerCase().replace(/(^|[-'])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return wishTemplate().replace(/\{name\}/g, first || full).replace(/\{fullname\}/g, full).replace(/\{cpa\}/g, DATA.cpa.name || "the association").replace(/\{age\}/g, info ? String(info.turns) : "");
}
/* Members to remind about within `maxDays`: Active, adult, not opted out, not yet wished this year. */
function birthdayDue(maxDays) {
  const today = new Date();
  return (DATA.beneficiaryCentre.register || []).map((r) => ({ r, info: r[8] === "Active" && r[13] !== true ? birthInfo(r, today) : null }))
    .filter((x) => x.info && x.info.days <= maxDays && x.info.turns >= 18 && !wishThisYear(x.r))
    .sort((a, b) => a.info.days - b.info.days || natCmp(a.r[1], b.r[1]));
}
/* Who goes on the Birthday shoutout poster for the day `days` ahead (0 = today): the Birthdays rules — active, not opted out —
   plus: under-18s are never listed (only counted, so the dialog can say how many were left off). */
function posterPeople(days) {
  const today = new Date(), out = { people: [], minors: 0, optedOut: 0, date: new Date(today.getFullYear(), today.getMonth(), today.getDate() + days) };
  (DATA.beneficiaryCentre.register || []).forEach((r) => {
    if (r[8] !== "Active") return;
    const i = birthInfo(r, today);
    if (!i || i.days !== days) return;
    if (r[13] === true) { out.optedOut++; return; }
    if (i.turns < 18) { out.minors++; return; }
    out.people.push({ name: String(r[1] || "").trim().replace(/\s+/g, " "), age: i.turns, ref: r[0] });
  });
  out.people.sort((a, b) => natCmp(a.name, b.name));
  return out;
}
/* The poster dialog (Birthdays toolbar, the banner and the dashboard alert all open this one). Sharing or downloading a poster
   marks today's shoutout as done, which quietens the banner and the alert until tomorrow. */
function openShoutout() {
  openBirthdayPoster({
    orgId, cpa: () => DATA.cpa, people: posterPeople, h: { esc, toast, govModal },
    markDone: () => { markPosterDone(orgId, isoDay(new Date())); paintBeneStrip(); if (onChange) onChange(); },
  });
}
async function sendBirthdayWish(r, info) {
  const num = waNumber(r[6]);
  if (!num) { toast("This member has no WhatsApp-able cell number — add one via Edit.", true); return; }
  window.open(`https://wa.me/${num}?text=${encodeURIComponent(wishMessage(r, info))}`, "_blank", "noopener");
  try {
    const w = await repo.addBirthdayWish(orgId, r._id, new Date().getFullYear());
    DATA.wishes = (DATA.wishes || []).filter((x) => x.beneficiary_id !== r._id).concat(w);
    renderCurrent(); if (onChange) onChange();
  } catch (e) { toast("WhatsApp opened, but the wish couldn't be recorded: " + (e.message || e), true); }
}
function editWishMessage() {
  openModal("Birthday wish message", [
    { key: "i", label: "Placeholders", type: "info", value: "{name} = first name · {fullname} · {cpa} = your CPA's name · {age} = the age they turn. Keep it short and warm — it opens in WhatsApp for you to review and send." },
    { key: "msg", label: "Message", type: "textarea", value: wishTemplate() },
  ], (o) => {
    try { localStorage.setItem("cpa360.bday.msg." + orgId, o.msg.trim() || DEFAULT_WISH); } catch (e) {}
    toast("Message saved for this CPA on this computer.");
  });
}
function renderBeneBirthdays(host) {
  const today = new Date(), yr = today.getFullYear();
  const active = (DATA.beneficiaryCentre.register || []).filter((r) => r[8] === "Active");
  const info = new Map();
  active.forEach((r) => { const i = birthInfo(r, today); if (i) info.set(r, i); });
  const rows = [...info.keys()].sort((a, b) => info.get(a).days - info.get(b).days || natCmp(a[1], b[1]));
  const noDob = active.length - rows.length;
  const eligible = (r) => r[13] !== true && info.get(r).turns >= 18;
  const t = bulkState("toggle:Birthdays");
  if (!t.init) { t.init = true; t.tog = { n30: true }; }
  const dueToday = rows.filter((r) => info.get(r).days === 0 && eligible(r) && !wishThisYear(r)).length;
  const wishedN = (DATA.wishes || []).filter((w) => w.year === yr).length;
  const dayLabel = (d) => (d === 0 ? pill("Today", "good") : d === 1 ? "Tomorrow" : `in ${d} days`);
  mountRegister(host, {
    title: "Birthdays", hint: "Nothing is sent automatically — “Send birthday wish” opens a pre-written WhatsApp message for you to review and send. Only active adult members who haven't opted out are shown a button.",
    stats: () => [
      statTile("Birthdays today", rows.filter((r) => info.get(r).days === 0).length, dueToday ? `${dueToday} still to wish` : "All wished", dueToday ? "warning" : "good"),
      statTile("Next 7 days", rows.filter((r) => info.get(r).days <= 7).length, "Coming up", ""),
      statTile("Wished this year", wishedN, "Opened in WhatsApp", "good"),
      statTile("No birth date yet", noDob, noDob ? "Add via Edit, import, or a full ID number" : "Everyone has one", noDob ? "warning" : "good"),
    ],
    columns: [{ label: "Birthday" }, { label: "Member" }, { label: "Turns", cls: "num" }, { label: "WhatsApp" }, { label: "Household / ODI" }, { label: "Wish" }],
    rows: () => rows,
    empty: rows.length ? "No birthdays in this window." : "No birth dates on the register yet — add them under Edit member, import them, or type a full 13-digit ID number (the birth date fills in automatically).",
    search: "Search name or ref…",
    toggles: [
      { key: "today", label: "Today", test: (r) => info.get(r).days === 0 },
      { key: "w7", label: "Next 7 days", test: (r) => info.get(r).days <= 7 },
      { key: "n30", label: "Next 30 days", test: (r) => info.get(r).days <= 30 },
      { key: "todo", label: "Still to wish", test: (r) => eligible(r) && !wishThisYear(r) },
    ],
    cell: (r) => {
      const i = info.get(r), num = waNumber(r[6]), w = wishThisYear(r), idx = DATA.beneficiaryCentre.register.indexOf(r);
      let wish;
      if (r[13] === true) wish = pill("Opted out", "neutral");
      else if (i.turns < 18) wish = `<span class="hint">Under 18 — greet via parent / guardian</span>`;
      else if (w) wish = pill("Wished " + fmtDay(String(w.at).slice(0, 10)), "good") + (CAN_EDIT ? ` <button type="button" class="linkbtn" data-bday-undo="${idx}">Undo</button>` : "");
      else if (!num) wish = `<span class="hint" style="color:var(--status-warning);">No cell number</span>` + (CAN_EDIT ? ` <button type="button" class="linkbtn" data-bday-edit="${idx}">Add</button>` : "");
      else if (CAN_EDIT) wish = `<button type="button" class="btn primary small" data-bday-send="${idx}">Send birthday wish</button>`;
      else wish = '<span class="hint">—</span>';
      return [
        `<b>${esc(i.date.toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short" }))}</b><div class="hint">${dayLabel(i.days)}</div>`,
        `<span style="font-weight:600;">${esc(r[1])}</span><div class="hint mono">${esc(r[0])}</div>`,
        `<span class="mono">${i.turns}</span>`,
        num ? `<span class="mono">${esc(prettyCell(num))}</span>` : '<span class="hint">—</span>',
        r[5] ? `<span class="mono">${esc(r[5])}</span><div class="hint">${esc(brmOdi(r) ? "ODI: " + brmOdi(r) : "")}</div>` : '<span class="hint">—</span>',
        wish,
      ];
    },
    manage: () => listEditor(BENE_EDITORS.register()),
    rerender: () => renderBeneBirthdays(host),
    extraTools: CAN_EDIT ? [`<button class="btn primary" data-bday-poster type="button" title="One poster listing everyone whose birthday it is — ready for WhatsApp Status">Birthday shoutout</button>`, `<button class="btn" data-bday-reminder type="button" title="Get a reminder every morning — in the platform, your phone calendar, email or WhatsApp">Daily reminder</button>`, `<button class="btn" data-bday-msg type="button">Edit wish message</button>`] : [],
    afterRender: (h) => {
      const reg = DATA.beneficiaryCentre.register;
      h.querySelectorAll("[data-bday-send]").forEach((b) => (b.onclick = () => { const r = reg[+b.dataset.bdaySend]; sendBirthdayWish(r, info.get(r)); }));
      h.querySelectorAll("[data-bday-edit]").forEach((b) => (b.onclick = () => editBeneficiaryRow(reg[+b.dataset.bdayEdit])));
      h.querySelectorAll("[data-bday-undo]").forEach((b) => (b.onclick = async () => {
        const w = wishThisYear(reg[+b.dataset.bdayUndo]);
        if (!w) return;
        try { await repo.removeBirthdayWish(w.id); DATA.wishes = DATA.wishes.filter((x) => x.id !== w.id); renderCurrent(); if (onChange) onChange(); }
        catch (e) { toast("Couldn't undo: " + (e.message || e), true); }
      }));
      const mb = h.querySelector("[data-bday-msg]"); if (mb) mb.onclick = editWishMessage;
      const pb = h.querySelector("[data-bday-poster]");
      if (pb) pb.onclick = openShoutout;
      const rb = h.querySelector("[data-bday-reminder]");
      if (rb) rb.onclick = () => openReminderDialog({ orgId, cpa: () => DATA.cpa, canEdit: CAN_EDIT, h: { esc, toast, govModal, fmtDay } });
    },
  });
}

/* ============ Beneficiary Master Register — official export ============
   A formal, paginated document for submission to the Registrar of Communal Property Associations
   (Dept. of Land Reform and Rural Development) or for the AGM/funders: letterhead, document number +
   check code, summary, the register (headers repeat on every page, "Page x of y"), then a
   certification page with the Chairperson's and Secretary's signatures and a stamp box.
   Formats: PDF (browser print), Word, CSV. Two layouts: the Department's "List of Beneficiaries" template
   (the default — see brmDeptRows) and a flat list with one row per member. The platform never stores
   full ID numbers, so IDs print masked. */
const BRM_TITLE = "Beneficiary Master Register";
const BRM_LAYOUTS = { dept: "Department format — List of Beneficiaries (ODI and 1st–6th descendants)", flat: "Flat list — one row per member" };
const natCmp = (a, b) => String(a || "").localeCompare(String(b || ""), undefined, { numeric: true, sensitivity: "base" });
function brmRows(reg, o) {
  let rows = reg.filter((r) => (o.scope === "all" ? true : o.scope === "selected" ? o.selected.has(String(r._id)) : r[8] === "Active"));
  if (o.verifiedOnly) rows = rows.filter((r) => r[9] === "Verified");
  return [...rows].sort((a, b) => (o.sort === "name" ? natCmp(a[1], b[1]) : natCmp(a[0], b[0])) || natCmp(a[1], b[1]));
}
function brmOdi(r) { return r[11] === "ODI" ? "Self (ODI)" : odiNameOf(householdOf(r[5])) || ""; }
function brmSummary(rows) {
  const c = (f) => rows.filter(f).length;
  return {
    total: rows.length, active: c((r) => r[8] === "Active"), deceased: c((r) => r[8] === "Deceased"),
    removed: c((r) => r[8] === "Removed"), transferred: c((r) => r[8] === "Transferred"),
    verified: c((r) => r[9] === "Verified"), notVerified: c((r) => r[9] !== "Verified"),
    female: c((r) => /^f/i.test(r[2])), male: c((r) => /^m/i.test(r[2])),
    households: new Set(rows.map((r) => r[5]).filter(Boolean)).size,
  };
}
function brmColumns(o) {
  const cols = [
    ["No.", (r, i) => String(i + 1)], ["Member no.", (r) => r[0] || ""], ["Full name", (r) => r[1] || ""], ["Gender", (r) => r[2] || ""],
    ["ID number (masked)", (r) => r[4] || ""],
  ];
  if (o.dob) cols.push(["Date of birth", (r) => fmtDay(r[3])]);
  cols.push(["Household", (r) => r[5] || ""], ["ODI", (r) => brmOdi(r)], ["Family position", (r) => r[11] || ""]);
  if (o.contact) cols.push(["Contact", (r) => r[6] || ""]);
  cols.push(["Date joined", (r) => fmtDay(r[7])], ["Status", (r) => r[8] || ""], ["Verification", (r) => r[9] || ""], ["Date verified", (r) => fmtDay(r[12])]);
  return cols;
}
/* Department layout — the Registrar's "List of Beneficiaries" template: one block per ODI family (numbered),
   each person on their own row under the columns of their generation (ODI, then 1st–6th descendant), in
   family-tree order. The ODI cell also names the family representative. IDs show the date-of-birth digits and
   the last 4 (e.g. 580720 *** 3087) — the middle digits are never stored. An ancestor outside the chosen scope
   (e.g. a deceased parent when exporting active members) is still printed, greyed, so the lineage reads. */
const DEPT_GENS = 6;
const DEPT_ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th"];
const DEPT_HEAD = ["No.", "Name of ODI", "ID no. of ODI", "Gender (M/F)", "Marital Status", "Address",
  ...DEPT_ORD.flatMap((o, i) => [`${o} Descendant${i ? "s" : ""}`, `ID ${o} Descendant`, "Gender (M/F)"])];
function brmGen(r) {
  if (r[11] === "ODI" || /-ODI$/.test(r[0] || "")) return 0;
  const m = /-D(\d+)-/.exec(r[0] || "") || /^(\d+)(?:st|nd|rd|th) Descendant/.exec(r[11] || "");
  return m ? +m[1] : null;
}
function brmDeptId(r) {
  const l4 = /(\d{4})$/.exec(String(r[4] || "").replace(/\s/g, "")), d = /^\d{2}(\d{2})-(\d{2})-(\d{2})/.exec(r[3] || "");
  if (d) return `${d[1]}${d[2]}${d[3]} *** ${l4 ? l4[1] : "****"}`;
  return r[4] || "";
}
const brmMF = (g) => (/^m/i.test(g || "") ? "M" : /^f/i.test(g || "") ? "F" : "");
const brmIsRep = (r) => /^Family Representative/.test(r[11] || "");
function brmDeptName(r, ctx) {
  const late = r[8] === "Deceased" ? " (late)" : r[8] === "Removed" || r[8] === "Transferred" ? ` (${r[8].toLowerCase()})` : "";
  return (r[1] || "") + late + (ctx ? " — shown for the family line only" : "");
}
function brmDeptRows(reg, o) {
  const keep = new Set(brmRows(reg, o));
  const byRef = new Map(reg.filter((r) => r[0]).map((r) => [r[0], r]));
  const parentOf = (r) => { const p = byRef.get(r[14] || ""); return p && p !== r && p[5] === r[5] ? p : null; };
  const kids = new Map();
  reg.forEach((r) => { const p = parentOf(r); if (p) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(r); } });
  const byHh = new Map();
  reg.forEach((r) => { const k = r[5] || ""; if (!byHh.has(k)) byHh.set(k, []); byHh.get(k).push(r); });
  const blank = () => Array(6 + DEPT_GENS * 3).fill("");
  const out = [];
  let no = 0;
  [...byHh.keys()].sort((a, b) => (!a) - (!b) || natCmp(a, b)).forEach((hh) => {
    const ms = byHh.get(hh);
    if (!ms.some((r) => keep.has(r))) return;
    const need = new Set();
    ms.filter((r) => keep.has(r)).forEach((r) => { for (let x = r, n = 0; x && n < 12 && !need.has(x); x = parentOf(x), n++) need.add(x); });
    const odi = ms.find((r) => brmGen(r) === 0);
    const rep = ms.find((r) => brmIsRep(r) && keep.has(r));
    const h = householdOf(hh) || [];
    const head = blank();
    head[0] = String(++no);
    head[1] = [odi ? brmDeptName(odi, !keep.has(odi)) : (odiNameOf(h) || (hh ? hh : "Not linked to an ODI family")),
      rep ? `Family Rep - ${rep[1]}${rep[6] ? " - " + rep[6] : ""}` : ""].filter(Boolean).join("\n");
    head[2] = [odi ? brmDeptId(odi) : "", rep ? brmDeptId(rep) : ""].filter(Boolean).join("\n");
    head[3] = odi ? brmMF(odi[2]) : "";
    head[4] = odi ? odi[15] || "" : "";
    head[5] = (odi && odi[16]) || h[16] || "";
    out.push({ cells: head, ctx: !!odi && !keep.has(odi), odi: true });
    const seen = new Set(odi ? [odi] : []);
    const place = (r) => {
      if (seen.has(r)) return; seen.add(r);
      const g = brmGen(r);
      if (need.has(r) && !(brmIsRep(r) && g == null)) {
        const c = blank(), gi = Math.min(Math.max(g || 1, 1), DEPT_GENS), b = 6 + (gi - 1) * 3;
        c[b] = brmDeptName(r, !keep.has(r)) + (g == null ? " (generation to be confirmed)" : g > DEPT_GENS ? ` (${g}th descendant)` : "");
        c[b + 1] = brmDeptId(r); c[b + 2] = brmMF(r[2]);
        out.push({ cells: c, ctx: !keep.has(r) });
      }
      (kids.get(r) || []).sort((a, z) => natCmp(a[0], z[0])).forEach(place);
    };
    (odi ? kids.get(odi) || [] : []).sort((a, z) => natCmp(a[0], z[0])).forEach(place);
    ms.filter((r) => !seen.has(r) && !parentOf(r))
      .sort((a, z) => (brmGen(a) ?? 99) - (brmGen(z) ?? 99) || natCmp(a[0], z[0])).forEach(place);
    ms.filter((r) => !seen.has(r)).forEach(place);
  });
  return out;
}
function brmDocNo(rows, asAt) {
  const check = fnv1a(rows.map((r) => [r[0], r[1], r[4], r[5], r[8], r[9]].join("~")).join("\n") + "|" + (DATA.cpa.reg || "") + "|" + asAt).toString(36).toUpperCase().padStart(7, "0").slice(0, 7);
  return { no: `BMR-${asAt.replace(/-/g, "")}-${check}`, check };
}
function brmHtml(rows, o, mode) {
  const cols = brmColumns(o), s = brmSummary(rows), word = mode === "word";
  const primary = DATA.cpa.brandPrimary || "#1c3a68", secondary = DATA.cpa.brandSecondary || "#2f7d4f";
  const { no, check } = brmDocNo(rows, o.asAt);
  const cpa = DATA.cpa.name || "", reg = DATA.cpa.reg || "";
  const asAtLong = new Date(o.asAt + "T00:00:00").toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });
  const cssStr = (t) => String(t).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const logo = DATA.cpa.logoDataUrl ? `<img src="${DATA.cpa.logoDataUrl}" alt="" height="54" style="height:54px;">` : "";
  const sigOn = o.sign && (DATA.cpa.chairSig || DATA.cpa.secretarySig);
  const stat = (k, v) => `<tr><td class="k">${esc(k)}</td><td class="v">${esc(v)}</td></tr>`;
  const css = `
    ${word ? "@page Section1{size:841.9pt 595.3pt;mso-page-orientation:landscape;margin:36pt 30pt 36pt 30pt;} div.Section1{page:Section1;}"
      : `@page{size:A4 landscape;margin:15mm 12mm 17mm;
          @top-left{content:"${cssStr(BRM_TITLE)}";font:8pt Calibri,Arial,sans-serif;color:#666;}
          @top-right{content:"${cssStr(cpa)}${reg ? " · " + cssStr(reg) : ""}";font:8pt Calibri,Arial,sans-serif;color:#666;}
          @bottom-left{content:"Document no. ${cssStr(no)}";font:8pt Calibri,Arial,sans-serif;color:#666;}
          @bottom-right{content:"Page " counter(page) " of " counter(pages);font:8pt Calibri,Arial,sans-serif;color:#666;}}`}
    body{font-family:Calibri,'Segoe UI',Arial,sans-serif;color:#1a1a1a;font-size:10pt;margin:0;}
    .bar{position:sticky;top:0;background:#14203a;color:#fff;padding:9px 14px;font-size:12px;display:flex;gap:12px;align-items:center;z-index:9;}
    .bar button{background:#b98a2e;color:#fff;border:0;border-radius:7px;padding:7px 14px;font-weight:700;cursor:pointer;}
    @media print{.bar{display:none}}
    .hdr{border-bottom:3pt solid ${primary};padding-bottom:8pt;margin-bottom:10pt;}
    .hdr table{border:0;width:100%;} .hdr td{border:0;padding:0;vertical-align:middle;}
    .org{font-size:9pt;letter-spacing:1.4pt;text-transform:uppercase;color:${secondary};font-weight:bold;}
    h1{font-size:22pt;margin:2pt 0 0;color:${primary};font-weight:bold;}
    .sub{font-size:10.5pt;color:#444;margin:2pt 0 0;}
    .meta{font-size:9pt;color:#333;}
    h2{font-size:11pt;color:#fff;background:${primary};padding:3pt 8pt;margin:12pt 0 5pt;}
    table{border-collapse:collapse;width:100%;}
    .sum td{border:.5pt solid #b5b5b5;padding:3pt 7pt;font-size:9.5pt;} .sum .k{width:22%;background:#eef2f7;font-weight:bold;color:${primary};} .sum .v{width:11%;text-align:right;}
    table.reg{font-size:7.8pt;margin-top:4pt;}
    table.reg th{background:${primary};color:#fff;padding:3pt 4pt;text-align:left;border:.5pt solid ${primary};}
    table.reg td{border:.5pt solid #bdbdbd;padding:2pt 4pt;vertical-align:top;}
    table.reg tr:nth-child(even) td{background:#f6f8fb;}
    table.reg.dept{font-size:6.4pt;} table.reg.dept th{padding:2pt 2pt;font-size:6.2pt;vertical-align:bottom;} table.reg.dept td{padding:1.5pt 2pt;}
    table.reg.dept tr td{background:#fff;} table.reg.dept tr.odi td{background:#eef2f7;border-top:1pt solid ${primary};font-weight:bold;}
    table.reg.dept tr.ctx td{color:#8a8a8a;font-style:italic;}
    thead{display:table-header-group;} tr{page-break-inside:avoid;break-inside:avoid;}
    .cert{page-break-before:always;break-before:page;}
    .cert p{font-size:10.5pt;line-height:1.5;margin:6pt 0;}
    .sig{width:100%;margin-top:18pt;} .sig td{border:0;width:50%;padding:0 18pt 0 0;vertical-align:bottom;height:64pt;}
    .sigline{border-top:.75pt solid #333;padding-top:3pt;font-size:9pt;} .sigline b{font-size:9.5pt;}
    .stamp{border:1pt dashed #888;width:120pt;height:90pt;text-align:center;color:#999;font-size:8.5pt;padding-top:36pt;}
    .fine{font-size:8pt;color:#666;margin-top:10pt;}
    .box td{border:.5pt solid #999;padding:6pt 8pt;font-size:9.5pt;height:24pt;}`;
  const dept = o.layout === "dept", br = (v) => esc(v).replace(/\n/g, "<br>");
  const head = dept ? DEPT_HEAD.map((h) => `<th>${esc(h)}</th>`).join("") : cols.map((c) => `<th>${esc(c[0])}</th>`).join("");
  const body = dept
    ? brmDeptRows(DATA.beneficiaryCentre.register || [], o).map((x) => `<tr class="${x.odi ? "odi" : ""}${x.ctx ? " ctx" : ""}">${x.cells.map((v) => `<td>${br(v)}</td>`).join("")}</tr>`).join("")
    : rows.map((r, i) => `<tr>${cols.map((c) => `<td>${esc(c[1](r, i))}</td>`).join("")}</tr>`).join("");
  const nCols = dept ? DEPT_HEAD.length : cols.length;
  const sigCellHtml = (which, label, nm) => `<td>${sigOn ? sigImg(which, 46) : "<div style=\"height:46px\"></div>"}<div class="sigline"><b>${esc(label)}</b><br>${esc(nm || "")}<br>Date: ${sigOn ? esc(fmtDay(isoDay(new Date()))) : "________________"}</div></td>`;
  return `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${esc(BRM_TITLE)} — ${esc(cpa)}</title>
  <style>${css}</style></head><body>
  ${word ? "" : `<div class="bar"><button onclick="window.print()">Print / Save as PDF</button><span>${rows.length} record${rows.length === 1 ? "" : "s"} · A4 landscape · choose “Save as PDF” as the printer · header and footer are built in — turn off the browser's own Headers and footers</span></div>`}
  <div class="${word ? "Section1" : ""}">
  <div class="hdr"><table><tr><td style="width:70pt;">${logo}</td><td>
    <div class="org">${esc(cpa)}${reg ? " · Registration no. " + esc(reg) : ""}</div>
    <h1>${esc(BRM_TITLE)}</h1>
    <div class="sub">Communal Property Associations Act, 1996 (Act 28 of 1996) — as at ${esc(asAtLong)}${o.period ? " · " + esc(o.period) : ""}</div></td>
    <td style="text-align:right;width:190pt;" class="meta">Document no.<br><b>${esc(no)}</b><br>Prepared for: the Registrar of Communal Property Associations,<br>Department of Land Reform and Rural Development${DATA.cpa.region ? `<br>${esc(DATA.cpa.region)}` : ""}</td></tr></table></div>
  <h2>Summary of the register</h2>
  <table class="sum"><tr>
    <td class="k">Members in this register</td><td class="v">${s.total}</td><td class="k">Verified</td><td class="v">${s.verified}</td><td class="k">Female</td><td class="v">${s.female}</td></tr><tr>
    <td class="k">Active</td><td class="v">${s.active}</td><td class="k">Not yet verified</td><td class="v">${s.notVerified}</td><td class="k">Male</td><td class="v">${s.male}</td></tr><tr>
    <td class="k">Deceased / removed / transferred</td><td class="v">${s.deceased} / ${s.removed} / ${s.transferred}</td><td class="k">Households represented</td><td class="v">${s.households}</td><td class="k">Scope</td><td class="v" style="text-align:left;">${o.scope === "all" ? "All members" : o.scope === "selected" ? "Selected members" : "Active members"}${o.verifiedOnly ? ", verified only" : ""}</td></tr></table>
  <h2>${dept ? `${esc(cpa.toUpperCase())} LIST OF BENEFICIARIES as at ${esc(asAtLong.toUpperCase())}` : "Register of members"}</h2>
  <table class="reg${dept ? " dept" : ""}"><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${nCols}">No members match the chosen scope.</td></tr>`}</tbody></table>
  <div class="cert">
    <div class="hdr"><div class="org">${esc(cpa)}${reg ? " · " + esc(reg) : ""}</div><h1 style="font-size:17pt;">Certification of the ${esc(BRM_TITLE)}</h1></div>
    <p>We, the undersigned office bearers of <b>${esc(cpa)}</b>${reg ? ` (registration no. ${esc(reg)})` : ""}, certify that this ${esc(BRM_TITLE)} (document no. <b>${esc(no)}</b>) has been extracted from the association's membership records, reflects <b>${s.total}</b> member${s.total === 1 ? "" : "s"} as at <b>${esc(asAtLong)}</b> — of whom <b>${s.verified}</b> ${s.verified === 1 ? "has" : "have"} been verified by the association — and is a true and accurate record to the best of our knowledge. It is submitted in terms of the Communal Property Associations Act, 1996 (Act 28 of 1996), to the Registrar of Communal Property Associations.</p>
    <p>${dept ? "Identity numbers show the date-of-birth digits and the last four digits (e.g. 580720 *** 3087); the middle digits are masked because the association's register does not hold full identity numbers. Members are listed by ODI family, each under the column of their generation." : "Identity numbers are shown masked (last four digits), as held on the association's register."} The full register, with supporting identity documents, is available from the association's records on request.</p>
    <table class="sig"><tr>${sigCellHtml("chair", "Chairperson", chairName())}${sigCellHtml("secretary", "Secretary", secName())}</tr></table>
    <table style="width:100%;margin-top:14pt;"><tr><td style="border:0;vertical-align:top;"><div class="stamp">Official stamp<br>of the Association</div></td>
      <td style="border:0;vertical-align:top;padding-left:20pt;"><table class="box"><tr><td style="width:40%;"><b>Date of the AGM at which the register was presented</b></td><td>&nbsp;</td></tr>
        <tr><td><b>For official use — Department reference no.</b></td><td>&nbsp;</td></tr><tr><td><b>Date received / received by</b></td><td>&nbsp;</td></tr></table></td></tr></table>
    <p class="fine">Document no. ${esc(no)} · check code ${esc(check)} · ${s.total} record${s.total === 1 ? "" : "s"} · generated ${esc(new Date().toLocaleString("en-ZA", { dateStyle: "long", timeStyle: "short" }))} from ${esc(cpa)}'s CPA360™ records. The check code changes if any member's name, ID, household, status or verification in this register changes, so a printed copy can be compared with the live register.</p>
  </div></div></body></html>`;
}
function brmCsv(rows, o) {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  if (o.layout === "dept") {
    const title = `${(DATA.cpa.name || "").toUpperCase()} LIST OF BENEFICIARIES as at ${new Date(o.asAt + "T00:00:00").toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }).toUpperCase()}`;
    return "﻿" + [q(title), DEPT_HEAD.map(q).join(","), ...brmDeptRows(DATA.beneficiaryCentre.register || [], o).map((x) => x.cells.map(q).join(","))].join("\r\n");
  }
  const cols = brmColumns(o);
  return "﻿" + [cols.map((c) => q(c[0])).join(","), ...rows.map((r, i) => cols.map((c) => q(c[1](r, i))).join(","))].join("\r\n");
}
function brmExport(o) {
  const reg = DATA.beneficiaryCentre.register || [];
  const rows = brmRows(reg, o);
  if (!rows.length) { toast("No members match those choices.", true); return; }
  const base = `${BRM_TITLE.replace(/ /g, "-")}-${govSafe(DATA.cpa.name)}-${o.asAt}`;
  if (o.format === "csv") { downloadFile(base + ".csv", brmCsv(rows, o), "text/csv"); toast(`CSV exported — ${rows.length} members.`); return; }
  if (o.format === "word") { downloadFile(base + ".doc", brmHtml(rows, o, "word"), "application/msword"); toast(`Word document exported — ${rows.length} members.`); return; }
  const url = URL.createObjectURL(new Blob([brmHtml(rows, o, "print")], { type: "text/html" }));
  const w = window.open(url, "_blank");
  if (!w) { toast("Please allow pop-ups to open the print view.", true); URL.revokeObjectURL(url); return; }
  w.opener = null;
  w.addEventListener("load", () => { setTimeout(() => { try { w.print(); } catch (e) {} }, 700); setTimeout(() => URL.revokeObjectURL(url), 120000); });
}
/* Verification report → verification-report.js (dashboard, progress over time / by generation / by household,
   data quality, who was verified in the period, optional outstanding list, sign-off). */
function verifReportDialog() {
  const today = isoDay(new Date()), monthAgo = isoDay(new Date(Date.now() - 30 * 86400000));
  openModal("Verification report", [
    { key: "i", label: "Verification report", type: "info", value: "A dated progress report on verifying the Master Beneficiary Register: a dashboard, progress over time, by generation and by household, data-quality gaps, everyone verified in the period, and a sign-off block." },
    { key: "asAt", label: "Report as at", type: "date", value: today },
    { key: "from", label: "Reporting period starts (for “verified in the period”)", type: "date", value: monthAgo },
    { key: "out", label: "List of members still to verify", type: "select", options: ["Leave out (shorter report)", "Include — grouped by household"], value: "Leave out (shorter report)" },
    { key: "format", label: "Format", type: "select", options: ["PDF (print view)", "Word (.doc)", "CSV (Excel) — progress per household"], value: "PDF (print view)" },
  ], (out) => {
    const reg = DATA.beneficiaryCentre.register || [];
    if (!reg.length) { toast("The register is empty — nothing to report on.", true); return; }
    const s = verificationStats(reg, { asAt: out.asAt || today, from: out.from || monthAgo, households: DATA.beneficiaryCentre.households || [] });
    const docNo = `VER-${s.asAt.replace(/-/g, "")}-${fnv1a(`${s.active}|${s.verified}|${s.disputed}|${DATA.cpa.reg || ""}|${s.asAt}`).toString(36).toUpperCase().padStart(6, "0").slice(0, 6)}`;
    const base = `Verification-Report-${govSafe(DATA.cpa.name)}-${s.asAt}`;
    if (/^CSV/.test(out.format)) { downloadFile(base + ".csv", verificationCsv(s), "text/csv"); toast(`CSV exported — ${s.byHousehold.length} households.`); return; }
    const html = (mode) => verificationReportHtml(s, { cpa: DATA.cpa, mode, docNo, outstanding: /^Include/.test(out.out), signers: { chair: chairName(), secretary: secName() } });
    if (/^Word/.test(out.format)) { downloadFile(base + ".doc", html("word"), "application/msword"); toast("Word report exported."); return; }
    const url = URL.createObjectURL(new Blob([html("print")], { type: "text/html" }));
    const w = window.open(url, "_blank");
    if (!w) { toast("Please allow pop-ups to open the report.", true); URL.revokeObjectURL(url); return; }
    w.opener = null;
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }, "Create report");
}
function brmDialog(selected) {
  const hasSig = !!(DATA.cpa.chairSig || DATA.cpa.secretarySig);
  const scopes = [["active", "Active members (recommended)"], ["all", "All members (incl. deceased, removed, transferred)"]];
  if (selected.size) scopes.push(["selected", `Only the ${selected.size} selected member${selected.size > 1 ? "s" : ""}`]);
  const fields = [
    { key: "i", label: BRM_TITLE, type: "info", value: "A formal register with the CPA's letterhead, summary, every member, and a certification page for the Chairperson and Secretary. Review it before you sign and submit." },
    { key: "layout", label: "Layout", type: "select", options: [BRM_LAYOUTS.dept, BRM_LAYOUTS.flat], value: BRM_LAYOUTS.dept },
    { key: "scope", label: "Who to include", type: "select", options: scopes.map((s) => s[1]), value: scopes[0][1] },
    { key: "ver", label: "Verification", type: "select", options: ["All members", "Verified members only"], value: "All members" },
    { key: "sort", label: "Order (flat list only — the Department format follows the family tree)", type: "select", options: ["By member number", "By name"], value: "By member number" },
    { key: "extra", label: "Extra columns (flat list only)", type: "select", options: ["None", "Date of birth", "Contact number", "Date of birth and contact number"], value: "None" },
    { key: "asAt", label: "Register as at", type: "date", value: isoDay(new Date()) },
    { key: "period", label: "Reporting period / financial year (optional)", type: "text", value: "" },
    { key: "sign", label: "Chairperson & Secretary signatures", type: "select", options: hasSig ? ["Apply the signatures from Brand Box", "Leave blank — I will sign by hand"] : ["Leave blank — I will sign by hand"], value: hasSig ? "Apply the signatures from Brand Box" : "Leave blank — I will sign by hand" },
    { key: "format", label: "Format", type: "select", options: ["PDF (print view)", "Word (.doc)", "CSV (Excel)"], value: "PDF (print view)" },
  ];
  openModal("Export — " + BRM_TITLE, fields, (out) => {
    brmExport({
      scope: (scopes.find((s) => s[1] === out.scope) || scopes[0])[0], verifiedOnly: out.ver === "Verified members only",
      sort: out.sort === "By name" ? "name" : "ref", dob: /birth/.test(out.extra), contact: /ontact/.test(out.extra),
      asAt: out.asAt || isoDay(new Date()), period: out.period, sign: /^Apply/.test(out.sign),
      format: /^Word/.test(out.format) ? "word" : /^CSV/.test(out.format) ? "csv" : "print", selected,
      layout: out.layout === BRM_LAYOUTS.flat ? "flat" : "dept",
    });
  }, "Export");
}
function renderBeneRegister(host) {
  const reg = DATA.beneficiaryCentre.register;
  const sel = bulkState("bene-register").selected;
  const selRows = reg.filter((r) => sel.has(String(r._id)));
  mountRegister(host, {
    title: "Master Beneficiary Register", importKey: "beneficiaries", stats: beneStats,
    hint: "One row per registered member. Status and verification drive the Beneficiaries domain of your score. Pencil = edit · paperclip = ID and supporting documents (red dot = no ID on file"
      + (reg.length ? `: ${reg.filter((r) => !memberHasId(r)).length} of ${reg.length}` : "") + ") · card icon = membership card.",
    columns: [{ label: "Ref." }, { label: "Full name" }, { label: "Family position" }, { label: "Gender" }, { label: "DOB" }, { label: "Household" },
      { label: "Contact" }, { label: "Joined" }, { label: "Status" }, { label: "Verification" }, { label: "Actions" }],
    rows: () => reg,
    empty: "No beneficiaries captured yet — Import a spreadsheet or add them.",
    cell: (r) => [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`,
      `<span style="font-weight:600;">${esc(r[1])}</span>`, r[11] ? `<span class="pill neutral">${esc(r[11])}</span>` : "—",
      esc(r[2]), `<span class="mono">${esc(r[3])}</span>`,
      !r[5] ? `<span class="hint">— not linked</span>`
        : `<button type="button" class="linkbtn mono" data-bene-hh="${esc(r[5])}" title="Open this household in the ODI register">${esc(r[5])}</button>`
          + (householdOf(r[5]) ? `<div class="hint">ODI: ${esc(odiNameOf(householdOf(r[5])) || "—")}</div>` : `<div class="hint" style="color:var(--status-warning);">not in ODI register</div>`),
      esc(r[6]), `<span class="mono">${esc(r[7])}</span>`,
      statusPill(r[8]), statusPill(r[9]), beneActionsHtml(r, reg.indexOf(r))],
    manage: () => listEditor(BENE_EDITORS.register()),
    addNew: { label: "Add beneficiary", editor: () => BENE_EDITORS.register(), after: (row) => { bulkState("bene-register").q = row[1] || ""; offerReceipt(row); } },
    bulkKey: "bene-register", filterCol: 8, filterLabel: "Status", section: "beneficiaries",
    search: "Search name, ref, ID, household, contact…",
    toggles: [
      { key: "noid", label: "No ID on file", test: (r) => !memberHasId(r) },
      { key: "nodob", label: "No date of birth", test: (r) => !parseIso(r[3]) },
      { key: "unver", label: "Not verified", test: (r) => r[9] !== "Verified" },
    ],
    rerender: () => renderBeneRegister(host),
    extraTools: [
      ...(CAN_EDIT ? [`<button class="btn primary" data-bene-idscan type="button" title="Upload an ID copy — the details are read for you and the rest is completed by hand">Add from ID copy</button>`] : []),
      `<button class="btn" data-bene-export type="button" title="Official Beneficiary Master Register — PDF, Word or CSV">Export register</button>`,
      `<button class="btn" data-bene-verif-report type="button" title="Verification progress report — dashboard, progress over time and by household (PDF, Word or CSV)">Verification report</button>`,
      `<button class="btn" data-bene-status-link type="button" title="A link beneficiaries open on their phone to check if they are verified — share it on WhatsApp">Status check link</button>`,
      `<button class="btn" data-bene-print-sel type="button"${selRows.length ? "" : " disabled"}>Print cards${selRows.length ? ` (${selRows.length})` : ""}</button>`,
      `<button class="btn" data-bene-print-all type="button">Print all active</button>`,
    ],
    afterRender: (h) => {
      const nav = [...h.querySelectorAll("[data-bene-card]")].map((b) => +b.dataset.beneCard);
      h.querySelectorAll("[data-bene-card]").forEach((b) => (b.onclick = () => openMemberCard(+b.dataset.beneCard, nav)));
      h.querySelectorAll("[data-bene-edit]").forEach((b) => (b.onclick = () => editBeneficiaryRow(reg[+b.dataset.beneEdit])));
      h.querySelectorAll("[data-bene-hh]").forEach((b) => (b.onclick = () => gotoHousehold(b.dataset.beneHh)));
      h.querySelectorAll("[data-bene-receipt]").forEach((b) => (b.onclick = () => openReceipt(reg[+b.dataset.beneReceipt])));
      h.querySelectorAll("[data-bene-docs]").forEach((b) => (b.onclick = () => openMemberDocs(reg[+b.dataset.beneDocs])));
      const idb = h.querySelector("[data-bene-idscan]");
      if (idb) idb.onclick = () => openIdIntake({
        orgId, register: () => DATA.beneficiaryCentre.register, roles: HOUSEHOLD_ROLES, statuses: BENE_STATUSES, verifs: VERIF_STATUSES,
        hhChoices, refFromHhLabel, maskId, inferRole: (hhRef, name) => inferHouseholdRole(householdOf(hhRef), name),
        commit, rerender: () => renderCurrent(), after: (row) => { bulkState("bene-register").q = row[1] || ""; offerReceipt(row); },
        h: { esc, toast, govModal, bumpDocCount },
      });
      const ex = h.querySelector("[data-bene-export]");
      if (ex) ex.onclick = () => brmDialog(new Set(selRows.map((r) => String(r._id))));
      const sl = h.querySelector("[data-bene-status-link]");
      if (sl) sl.onclick = () => openStatusChecker();
      const vr = h.querySelector("[data-bene-verif-report]");
      if (vr) vr.onclick = verifReportDialog;
      const ps = h.querySelector("[data-bene-print-sel]");
      if (ps) ps.onclick = () => printCardsDialog(selRows, "Print membership cards");
      const pa = h.querySelector("[data-bene-print-all]");
      if (pa) pa.onclick = () => {
        const act = reg.filter((r) => r[8] === "Active");
        if (!act.length) { toast("No active members on the register.", true); return; }
        printCardsDialog(act, `Print cards for all ${act.length} active members`);
      };
    },
  });
}
function renderBeneVerification(host) {
  const b = beneRollup();
  const t = b.total || 1;
  const reg = DATA.beneficiaryCentre.register || [];
  const byStatus = VERIF_STATUSES.map((s) => ({ s, n: reg.filter((r) => r[9] === s && r[8] !== "Removed").length }));
  const evidence = docCount("beneficiary", null);
  host.innerHTML = `
    <div class="grid grid-4">${beneStats().join("")}</div>
    <div class="split split-bene" style="margin-top:18px;">
      <div class="card">
        <div class="card-head"><h3>Verification status</h3>${CAN_EDIT ? `<button class="btn" id="bene-edit-figures" type="button">Edit fallback figures</button>` : ""}</div>
        <div class="chart-wrap">${donut([
          { value: b.verified, color: "var(--status-good)" },
          { value: b.pending, color: "var(--status-warning)" },
          { value: b.disputed, color: "var(--status-critical)" },
        ])}<div class="legend">
          <span class="sw"><i style="background:var(--status-good)"></i>Verified</span>
          <span class="sw"><i style="background:var(--status-warning)"></i>Pending</span>
          <span class="sw"><i style="background:var(--status-critical)"></i>Disputed / Rejected</span></div></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Breakdown</h3>
          <button class="btn view-ok" id="bene-evidence-btn" type="button">Evidence library${evidence ? ` · ${evidence}` : ""}</button></div>
        <table><tbody>${byStatus.map((x) => `<tr><td>${statusPill(x.s)}</td>
          <td class="num mono" style="font-weight:600;">${x.n}</td>
          <td style="color:var(--ink-muted);">${fmtPct(x.n / t * 100)}</td></tr>`).join("")}</tbody></table>
        <dl class="kv" style="margin-top:14px;">
          <dt>Households represented</dt><dd>${(b.households || 0).toLocaleString()}</dd>
          <dt>Female / Male</dt><dd>${b.female || 0} / ${b.male || 0}</dd>
          <dt>Succession cases open</dt><dd>${b.succession || 0}</dd>
        </dl>
      </div>
    </div>`;
  const ef = host.querySelector("#bene-edit-figures");
  if (ef) ef.onclick = editBeneficiary;
  host.querySelector("#bene-evidence-btn").onclick = () => attachmentsModal("beneficiary", null, "Beneficiary verification evidence");
}
/* Each household is a family tree rooted at its ODI: the ODI, the Family
   Representative and up to 7 descendants — is a real beneficiary. Each
   becomes its own row in the Master Beneficiary Register, tagged with its
   Family position (see HOUSEHOLD_ROLES) so 1st…7th Descendant is a
   proper field, not a number you have to infer. People are matched to the
   register by name, ID ending and household (never by member no.), so running
   it again adds only people who aren't there yet and never renames, re-roles
   or re-numbers an existing member — it only fills a missing ID ending. A
   household never gets a second ODI or family representative; anyone who only
   possibly matches an existing member is skipped and counted for review. New
   people get the next member no. (MCPA-004-D2-7). Mutates
   DATA.beneficiaryCentre.register directly — caller commits. */
function extractOneHousehold(h, reg) {
  const hhRef = h[0];
  const slots = [
    { suffix: "ODI", name: h[2], id: h[3], role: "ODI" },
    { suffix: "REP", name: h[1], id: "", role: "Family Representative" },
    { suffix: "D1", name: h[4], id: h[5], role: "1st Descendant" },
    { suffix: "D2", name: h[6], id: h[7], role: "2nd Descendant" },
    { suffix: "D3", name: h[8], id: h[9], role: "3rd Descendant" },
    { suffix: "D4", name: h[10], id: h[11], role: "4th Descendant" },
    { suffix: "D5", name: h[24], id: h[25], role: "5th Descendant" },
    { suffix: "D6", name: h[26], id: h[27], role: "6th Descendant" },
    { suffix: "D7", name: h[28], id: h[29], role: "7th Descendant" },
  ];
  let created = 0, updated = 0, present = 0, review = 0;
  slots.forEach((s) => {
    // the representative field often carries notes ("Sabelo Nkosi, ID 8011…, Tel 082…") — keep only the name
    let name = String(s.name || "").trim();
    if (s.role === "Family Representative") name = (name.split(/,|;|\s-\s|\bID\b|\bTel\b|\(/i)[0] || "").replace(/^Family rep:\s*/i, "").trim();
    if (!name || /\d/.test(name)) return;
    const idm = maskId(s.id);
    const mine = reg.filter((r) => r[5] === hhRef);
    if (s.role === "ODI" && mine.some((r) => r[11] === "ODI")) { present++; return; }
    if (s.role === "Family Representative" && mine.some((r) => /^Family Representative/.test(r[11] || ""))) { present++; return; }
    const m = findRegisterMatch({ name, last4: last4(idm), dob: "" }, reg, hhRef);
    if (m && m.level === "exact") {
      if (idm && !m.row[4]) { m.row[4] = idm; updated++; } else present++;
      return;
    }
    if (m) { review++; return; }
    const ref = memberRef(hhRef, s.role, new Set(reg.map((r) => String(r[0] || ""))));
    reg.push([ref, name, "Unspecified", "", idm, hhRef, "", "", "Active", "Pending", `Extracted as ${s.role} of household ${hhRef}.`, s.role, "", false, ""]);
    created++;
  });
  return { created, updated, present, review };
}
function extractHouseholdsAsBeneficiaries() {
  const bulk = bulkState("bene-households");
  const households = DATA.beneficiaryCentre.households;
  const chosen = households.filter((h) => bulk.selected.has(String(h._id)));
  if (!chosen.length) { toast("Select one or more households first (the checkbox on the left of each row).", true); return; }

  const reg = DATA.beneficiaryCentre.register;
  let created = 0, updated = 0, present = 0, review = 0;
  chosen.forEach((h) => { const r = extractOneHousehold(h, reg); created += r.created; updated += r.updated; present += r.present; review += r.review; });
  const more = `${present ? ` ${present} already on the register.` : ""}${review ? ` ${review} skipped because they may already be on the register under a slightly different name — check and add them by hand if they're new.` : ""}`;
  if (!created && !updated) { toast((present || review ? "Nobody new to add." : "Nothing to extract — the selected household(s) have no names filled in yet.") + more, !present && !review); return; }
  commit("beneficiaries");
  toast(`Added ${created} new beneficiar${created === 1 ? "y" : "ies"}${updated ? `, filled in the ID ending for ${updated}` : ""}.${more}`);
}
const TREE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="3" width="6" height="4" rx="1"/><rect x="3" y="17" width="6" height="4" rx="1"/><rect x="15" y="17" width="6" height="4" rx="1"/><path d="M12 7v5M6 17v-3a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3"/></svg>';
/* Family tree upload / scan / review → family-tree.js (needs a saved household so files have somewhere to live). */
function openFamilyTreeFor(h) {
  if (!h) return;
  if (!h._id) { toast("Save the household first.", true); return; }
  openFamilyTree({
    orgId, canEdit: CAN_EDIT, household: h,
    register: () => DATA.beneficiaryCentre.register, disputes: () => DATA.beneficiaryCentre.disputes,
    commit, rerender: () => renderCurrent(),
    h: { esc, toast, pill, statTile, govModal, confirmModal, maskId, dobFromSaId, bumpDocCount, fmtDay },
  });
}
/* Intake tab → intake.js: documents members send through the CPA's private submission link (WhatsApp-friendly), reviewed here */
function renderBeneIntake(host) {
  renderIntake(host, {
    orgId, canEdit: CAN_EDIT, cpa: () => DATA.cpa, households: () => DATA.beneficiaryCentre.households, register: () => DATA.beneficiaryCentre.register,
    rerender: () => renderCurrent(), openFamilyTree: (h) => openFamilyTreeFor(h),
    /* keep the tab's "(n new)" count, the banner and the dashboard alert in step with what the inbox shows */
    newCount: () => DATA.intakeNew || 0,
    setNewCount: (n) => { DATA.intakeNew = n; paintBeneStrip(); if (onChange) onChange(); },
    openIdIntake: (o) => openIdIntake({
      orgId, register: () => DATA.beneficiaryCentre.register, roles: HOUSEHOLD_ROLES, statuses: BENE_STATUSES, verifs: VERIF_STATUSES,
      hhChoices, refFromHhLabel, maskId, inferRole: (hhRef, name) => inferHouseholdRole(householdOf(hhRef), name),
      commit, rerender: () => renderCurrent(), h: { esc, toast, govModal, bumpDocCount }, ...o,
    }),
    h: { esc, toast, govModal, confirmModal, bumpDocCount },
  });
}
/* Family Trees tab → family-trees.js (automatic trees + charts per household, PNG/PDF downloads) */
function renderBeneFamilyTrees(host) {
  renderFamilyTrees(host, {
    cpa: () => DATA.cpa, households: () => DATA.beneficiaryCentre.households, register: () => DATA.beneficiaryCentre.register,
    canEdit: CAN_EDIT, commit, rerender: () => renderCurrent(), editMember: (row, after) => editBeneficiaryRow(row, after),
    signers: () => ({ chair: chairName(), secretary: secName(), chairSig: DATA.cpa.chairSig, secretarySig: DATA.cpa.secretarySig }),
    h: { esc, statTile, toast, govModal, fmtDay },
  });
}
function renderBeneHouseholds(host) {
  const reg = DATA.beneficiaryCentre.register || [];
  const bulk = bulkState("bene-households");
  const selN = DATA.beneficiaryCentre.households.filter((h) => bulk.selected.has(String(h._id))).length;
  mountRegister(host, {
    title: "Household Records", importKey: "households",
    hint: "Households are a summary/rollup of the family — a household is not itself a beneficiary. Member names and "
      + "IDs live in the Master Beneficiary Register (filter it by Household ref. to see who's in a household); "
      + "“Members” below is a live count from there, not typed in by hand. Importing a spreadsheet here also "
      + "creates each ODI, Family Representative and descendant as a beneficiary automatically. After manual edits, "
      + "select households below and use “Extract” to re-sync the Master Register.",
    columns: [{ label: "Household ID" }, { label: "ODI" }, { label: "Household Head" },
      { label: "Members", cls: "num" }, { label: "Family tree" }, { label: "Verification" }, { label: "Dispute" }, { label: "Resident?" }, { label: "Status" }],
    rows: () => DATA.beneficiaryCentre.households,
    empty: "No households recorded.",
    cell: (r) => {
      // ID numbers are masked-entry fields (see the Add/Edit form) and — same as the
      // Master Beneficiary Register — never surfaced in the list view, only there.
      const members = reg.filter((x) => x[5] === r[0] && x[8] !== "Removed").length;
      return [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`,
        `<span style="font-weight:600;">${esc(r[2])}</span>`,
        esc(r[1]), members ? `<button type="button" class="linkbtn mono" data-hh-members="${esc(r[0])}" title="Show these members in the Master Register">${members}</button>` : `<span class="mono">0</span>`,
        `<button type="button" class="doc-chip${docCount("household-tree", r._id) ? "" : " missing"}" data-hh-tree="${esc(r[0])}" title="Family tree — upload, scan &amp; add members (${docCount("household-tree", r._id)} on file)" aria-label="Family tree for household ${esc(r[0])}">${TREE_ICON}${docCount("household-tree", r._id) ? `<span>${docCount("household-tree", r._id)}</span>` : ""}</button>`,
        (() => {
          const c = hhVerifCounts(r[0]);
          if (!c.total || r[17] === "Disputed" || r[17] === "Rejected") return statusPill(r[17] || "Pending");
          return pill(`${c.verified} of ${c.total} verified`, c.verified === c.total ? "good" : c.verified ? "warning" : "neutral");
        })(),
        r[22] ? pill(r[23] ? `Disputed (${esc(r[23])})` : "Disputed", "critical") : pill("None", "neutral"),
        pill(r[13] ? "Resident" : "Not resident", r[13] ? "good" : "neutral"), statusPill(r[12])];
    },
    manage: () => listEditor(BENE_EDITORS.households()),
    addNew: { label: "Add household", editor: () => BENE_EDITORS.households(), after: (row) => { bulkState("bene-households").q = row[0] || ""; } },
    bulkKey: "bene-households", filterCol: 12, filterLabel: "Status", section: "households",
    search: "Search ODI, representative, descendants, ref…",
    rerender: () => renderBeneHouseholds(host),
    extraTools: [`<button class="btn" data-reg-extract type="button"${selN ? "" : " disabled"}>Extract${selN ? ` (${selN})` : ""} → Beneficiaries</button>`,
      ...(CAN_EDIT ? [`<button class="btn primary" data-hh-import type="button" title="Upload new family trees / a household register as PDF, Excel, CSV or a photo and match its columns">Import family trees (PDF / sheet)</button>`] : [])],
    afterRender: (h) => {
      const b = h.querySelector("[data-reg-extract]");
      if (b) b.onclick = () => extractHouseholdsAsBeneficiaries();
      const imp = h.querySelector("[data-hh-import]");
      if (imp) imp.onclick = () => openHouseholdImport({
        orgId, canEdit: CAN_EDIT, targets: IMPORT.households.targets, make: IMPORT.households.make,
        households: () => DATA.beneficiaryCentre.households, register: () => DATA.beneficiaryCentre.register, disputes: () => DATA.beneficiaryCentre.disputes,
        parseCSV, parseXLSX, commit, nextRef: (k) => `MCPA-${String(householdMaxSeq() + 1 + k).padStart(3, "0")}`,
        h: { esc, toast, statTile, govModal },
      });
      h.querySelectorAll("[data-hh-members]").forEach((m) => (m.onclick = () => gotoHouseholdMembers(m.dataset.hhMembers)));
      h.querySelectorAll("[data-hh-tree]").forEach((b) => (b.onclick = () => openFamilyTreeFor(DATA.beneficiaryCentre.households.find((x) => x[0] === b.dataset.hhTree))));
    },
  });
}
function renderBeneSuccession(host) {
  const s = DATA.beneficiaryCentre.succession;
  const open = s.filter((r) => !["Registered", "Rejected"].includes(r[6])).length;
  mountRegister(host, {
    title: "Succession Cases", importKey: "succession_cases",
    hint: "Transfer of membership on the death of a beneficiary.",
    stats: () => [
      statTile("Cases", s.length, "On record", ""),
      statTile("Open", open, "Not yet registered", open ? "warning" : "good"),
      statTile("Registered", s.filter((r) => r[6] === "Registered").length, "Completed", "good"),
      statTile("Awaiting nominee", s.filter((r) => !r[3] || /not yet/i.test(r[3])).length, "No successor named", ""),
    ],
    columns: [{ label: "Deceased ref." }, { label: "Deceased" }, { label: "Date of death" }, { label: "Successor" }, { label: "Relationship" }, { label: "Lodged" }, { label: "Status" }],
    rows: () => s,
    empty: "No succession cases recorded.",
    cell: (r) => [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`, `<span style="font-weight:600;">${esc(r[1])}</span>`,
      `<span class="mono">${esc(r[2])}</span>`, esc(r[3]), esc(r[4]), `<span class="mono">${esc(r[5])}</span>`, statusPill(r[6])],
    manage: () => listEditor(BENE_EDITORS.succession()),
    addNew: { label: "Add succession case", editor: () => BENE_EDITORS.succession() },
    bulkKey: "bene-succession", filterCol: 6, filterLabel: "Status", section: "succession_cases",
    search: "Search deceased, successor, ref…",
    rerender: () => renderBeneSuccession(host),
  });
}
function renderBeneDeceased(host) {
  const reg = DATA.beneficiaryCentre.register || [];
  const dead = reg.filter((r) => r[8] === "Deceased");
  const sMap = {};
  (DATA.beneficiaryCentre.succession || []).forEach((s) => { if (s[0]) sMap[s[0]] = s[6]; });
  const ss = bulkState("bene-deceased");
  const q = (ss.q || "").trim().toLowerCase();
  const shown = q
    ? dead.filter((r) => { const hay = [...r, sMap[r[0]] || ""].filter((v) => typeof v === "string" || typeof v === "number").join(" ").toLowerCase(); return q.split(/\s+/).every((w) => hay.includes(w)); })
    : dead;
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Deceased on register", dead.length, "Status = Deceased", "")}
      ${statTile("Succession lodged", dead.filter((r) => sMap[r[0]]).length, "Linked case exists", "")}
      ${statTile("No succession case", dead.filter((r) => !sMap[r[0]]).length, "Needs a case opened", dead.filter((r) => !sMap[r[0]]).length ? "warning" : "good")}
      ${statTile("Registered successions", Object.values(sMap).filter((v) => v === "Registered").length, "Completed transfers", "good")}
    </div>
    <div class="card-head" style="margin:18px 0 10px;"><div><h3 style="font-size:13px;">Deceased Members</h3>
      <span class="hint">Set a member's status to "Deceased" in the Master Register; open a case in Succession.</span></div>
      <span class="reg-search-wrap"><input type="search" class="reg-search" data-reg-search autocomplete="off" placeholder="Search name, ref, household…" value="${esc(ss.q || "")}" aria-label="Search Deceased Members">${q ? `<span class="hint reg-search-n">${shown.length} of ${dead.length}</span>` : ""}</span></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Ref.</th><th>Full name</th><th>Household</th><th>Joined</th><th>Succession case</th></tr></thead>
      <tbody>${shown.length ? shown.map((r) => `<tr>
        <td class="mono" style="color:var(--ink-muted);">${esc(r[0])}</td>
        <td style="font-weight:600;">${esc(r[1])}</td>
        <td class="mono">${esc(r[5])}</td>
        <td class="mono">${esc(r[7])}</td>
        <td>${sMap[r[0]] ? statusPill(sMap[r[0]]) : `<span class="pill critical">None</span>`}</td>
      </tr>`).join("") : emptyRow(5, q ? `No match for “${ss.q.trim()}” — try fewer or shorter words.` : "No members marked deceased.")}</tbody>
    </table></div>`;
  const si = host.querySelector("[data-reg-search]");
  si.oninput = () => {
    ss.q = si.value;
    clearTimeout(ss.timer);
    ss.timer = setTimeout(() => {
      const pos = si.selectionStart;
      renderBeneDeceased(host);
      const n = host.querySelector("[data-reg-search]");
      if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} }
    }, 150);
  };
  si.onkeydown = (e) => { if (e.key === "Escape" && si.value) { si.value = ""; si.oninput(); } };
}
/* New applications — a family asking to be added to the register as descendants of an ODI. The checklist
   records which supporting documents the CPA has received; the documents themselves attach to the
   application (section "bene-application"). The police affidavit is the one the committee can't decide without. */
const APP_STATUSES = ["Received", "Under Review", "Awaiting Documents", "Recommended", "Approved", "Rejected", "Added to Register"];
const APP_CLOSED = ["Approved", "Rejected", "Added to Register"];
const APP_AFFIDAVIT = "Police affidavit — sworn statement commissioned at SAPS";
const APP_EVIDENCE = [
  "Completed application form",
  APP_AFFIDAVIT,
  "Certified ID copy of the applicant",
  "Certified ID copies of the family members applying",
  "Family tree showing descent from the ODI",
  "Birth certificates linking each generation to the ODI",
  "Death certificate of the ODI",
  "Death certificates of deceased parents / grandparents",
  "Marriage certificate(s)",
  "Letter from the Traditional Council / Induna",
  "Confirmation letter from the ODI's family or household representative",
  "Proof of the family's historical link to the land (removal records, old permits, photos)",
  "Proof of current address",
];
const appOpenCount = () => (DATA.beneficiaryCentre.applications || []).filter((r) => !APP_CLOSED.includes(r[12])).length;
function nextAppRef() {
  const y = new Date().getFullYear(), pre = `APP-${y}-`;
  const max = (DATA.beneficiaryCentre.applications || []).reduce((m, r) => String(r[0]).startsWith(pre) ? Math.max(m, parseInt(String(r[0]).slice(pre.length), 10) || 0) : m, 0);
  return pre + String(max + 1).padStart(3, "0");
}
function editApplication(r) {
  const cfg = BENE_EDITORS.applications();
  openModal("Application — " + (r[1] || "(no family)"), cfg.fields(r), (o) => { cfg.write(r, o); renderCurrent(); commit(cfg.section); });
}
function renderBeneApplications(host) {
  const a = (DATA.beneficiaryCentre.applications ||= []);
  const open = a.filter((r) => !APP_CLOSED.includes(r[12]));
  const noAffidavit = open.filter((r) => !(r[11] || []).includes(APP_AFFIDAVIT)).length;
  mountRegister(host, {
    title: "New Applications", hint: "Families applying to be added to the register as descendants of an ODI — who is applying, the evidence received and the committee's decision. Attach the documents with the paperclip.",
    stats: () => [
      statTile("Applications", a.length, "On record", ""),
      statTile("Open", open.length, "Awaiting a decision", open.length ? "warning" : "good"),
      statTile("No police affidavit", noAffidavit, "Open applications missing it", noAffidavit ? "critical" : "good"),
      statTile("Approved", a.filter((r) => r[12] === "Approved" || r[12] === "Added to Register").length, "Incl. added to the register", "good"),
    ],
    columns: [{ label: "Ref." }, { label: "Family" }, { label: "Applicant" }, { label: "Claimed ODI" }, { label: "People" }, { label: "Lodged" },
      { label: "Evidence" }, { label: "Docs" }, { label: "Status" }, { label: "" }],
    rows: () => a,
    empty: "No applications yet — use “Add application” when a family applies.",
    cell: (r) => {
      const ev = r[11] || [], aff = ev.includes(APP_AFFIDAVIT);
      return [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`, `<span style="font-weight:600;">${esc(r[1])}</span>`,
        esc(r[2]) + (r[4] ? `<div class="hint">${esc(r[4])}</div>` : ""),
        esc(r[6]) + (r[7] ? `<div class="hint mono">${esc(r[7])}</div>` : ""),
        `<span class="mono">${esc(r[9])}</span>`, `<span class="mono">${esc(r[10])}</span>`,
        `<span class="mono">${ev.length}/${APP_EVIDENCE.length}</span> ${aff ? pill("Affidavit", "good") : pill("No affidavit", "critical")}`,
        docChip("bene-application", r._id, "Application documents"), statusPill(r[12]),
        CAN_EDIT ? `<button type="button" class="btn small" data-app-i="${a.indexOf(r)}">Open</button>` : ""];
    },
    manage: () => listEditor(BENE_EDITORS.applications()),
    addNew: { label: "Add application", editor: () => BENE_EDITORS.applications() },
    bulkKey: "bene-applications", filterCol: 12, filterLabel: "Status", section: "beneficiary_applications",
    search: "Search family, applicant, ODI, ref…",
    extraTools: [`<button class="btn" data-app-form type="button" title="A fillable PDF the family can type into or print and complete by hand">Download application form (PDF)</button>`],
    rerender: () => renderBeneApplications(host),
  });
  const af = host.querySelector("[data-app-form]");
  if (af) af.onclick = () => {
    const name = (DATA.cpa.name || "CPA").replace(/[\\/:*?"<>|]+/g, " ").trim();
    saveBlobAs(new Blob([makeApplicationFormPdf({ cpaName: DATA.cpa.name, cpaReg: DATA.cpa.reg })], { type: "application/pdf" }), `Application for membership - ${name}.pdf`);
    toast("Application form downloaded — a fillable PDF to type into or print.");
  };
  wireDocChips(host, a, (r) => `Application documents — ${r[1] || r[0]}`);
  host.querySelectorAll("[data-app-i]").forEach((b) => (b.onclick = () => { const r = a[+b.dataset.appI]; if (r) editApplication(r); }));
}
const DISPUTE_TYPES = ["Duplicate", "Identity", "Membership", "Boundary", "Other"];
function renderBeneDisputes(host) {
  const d = DATA.beneficiaryCentre.disputes;
  const open = d.filter((r) => !["Resolved"].includes(r[5])).length;
  mountRegister(host, {
    title: "Duplicate / Conflict Cases", importKey: "beneficiary_disputes",
    hint: "Duplicate records, identity mismatches, membership claims and boundary disputes.",
    stats: () => [
      statTile("Cases", d.length, "On record", ""),
      statTile("Open", open, "Unresolved", open ? "critical" : "good"),
      statTile("Duplicates", d.filter((r) => r[1] === "Duplicate").length, "Suspected duplicate records", ""),
      statTile("Resolved", d.filter((r) => r[5] === "Resolved").length, "Closed out", "good"),
    ],
    columns: [{ label: "Ref." }, { label: "Type" }, { label: "Parties" }, { label: "Description" }, { label: "Raised" }, { label: "Status" }],
    rows: () => d,
    empty: "No cases recorded.",
    cell: (r) => [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`, `<span class="pill neutral">${esc(r[1])}</span>`,
      esc(r[2]), `<span style="color:var(--ink-2);min-width:220px;display:inline-block;">${esc(r[3])}</span>`,
      `<span class="mono">${esc(r[4])}</span>`, statusPill(r[5])],
    manage: () => listEditor(BENE_EDITORS.disputes()),
    addNew: { label: "Add case", editor: () => BENE_EDITORS.disputes() },
    bulkKey: "bene-disputes", filterCol: 5, filterLabel: "Status", section: "beneficiary_disputes",
    search: "Search parties, description, ref…",
    rerender: () => renderBeneDisputes(host),
  });
}
function renderBeneEvidence(host) {
  mountFileList(host, "beneficiary", null, "Verification Evidence",
    "Certified IDs, proof of residence, verification meeting minutes and the signed beneficiary list.");
}

/* ============ Administration Centre ============ */
const ADMIN_TABS = [
  { id: "overview", label: "Overview" },
  { id: "correspondence", label: "Correspondence" },
  { id: "doa", label: "Delegation of Authority" },
  { id: "policies", label: "Policies & SOPs" },
  { id: "records", label: "Records Index" },
];
const ADMIN_PANELS = {
  overview: renderAdminOverview, correspondence: renderAdminCorr, doa: renderAdminDoa,
  policies: renderAdminPolicies, records: renderAdminRecords,
};
function renderAdministration() {
  const strip = $("administration-subtabs");
  strip.innerHTML = subtabStrip("administration", ADMIN_TABS);
  wireSubtabs(strip);
  (ADMIN_PANELS[SUBTAB.administration || "overview"] || renderAdminOverview)($("administration-body"));
}
function renderAdminOverview(host) {
  const d = DATA.score.domains.find((x) => x.name === "Administration") || { achieved: 0, weight: 10 };
  const crits = critFor("Administration");
  const now = new Date();
  const corrOpen = DATA.admin.correspondence.filter((r) => !["Closed"].includes(r[8])).length;
  const polDue = DATA.admin.policies.filter((r) => r[4] && new Date(r[4]) < now).length;
  const polDraft = DATA.admin.policies.filter((r) => ["Draft", "Under Review"].includes(r[6])).length;
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Administration Score", `${domainScore(d)} / ${d.weight}`, "Institutional Performance domain", "")}
      ${statTile("Open correspondence", corrOpen, "Awaiting action or reply", corrOpen ? "warning" : "good")}
      ${statTile("Policies & SOPs", DATA.admin.policies.length, `${polDraft} in draft / review`, polDraft ? "warning" : "good")}
      ${statTile("Delegation lines", DATA.admin.doa.length, "In the authority matrix", "")}
    </div>
    ${polDue ? `<div class="callout" style="margin-top:14px;">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3.5 22 20H2z"/><path d="M12 10v4M12 17.2v.1"/></svg>
      <div>${polDue} polic${polDue > 1 ? "ies are" : "y is"} past their review date. Open the Policies &amp; SOPs tab.</div></div>` : ""}
    <div class="grid grid-2" style="margin-top:16px;">
      <div class="card">
        <div class="card-head"><h3>Administration rubric</h3>
          <button class="btn view-ok" data-goto="#/v/score" type="button">Score this domain</button></div>
        ${crits.length ? `<ul class="crit-list">${crits.map((c) => {
          const cp = Math.round((+c.achieved || 0) / (c.weight || 1) * 100);
          return `<li><span class="crit-name">${esc(c.name)}</span>
            <span class="bar-track sm"><span class="bar-fill ${healthTone(cp)}" style="width:${Math.max(3, cp)}%"></span></span>
            <span class="mono crit-val">${(+c.achieved || 0)}/${c.weight}</span></li>`;
        }).join("")}</ul>` : `<p class="muted">Score this domain on Institutional Performance.</p>`}
      </div>
      <div class="card">
        <div class="card-head"><h3>Records at a glance</h3>
          <button class="btn view-ok" data-goto="#/v/masterfile" type="button">Master File</button></div>
        <dl class="kv">
          <dt>Record series tracked</dt><dd>${DATA.admin.records.length}</dd>
          <dt>Digital or hybrid</dt><dd>${DATA.admin.records.filter((r) => r[2] !== "Physical").length}</dd>
          <dt>Archived series</dt><dd>${DATA.admin.records.filter((r) => r[6] === "Archived").length}</dd>
        </dl>
        <p class="hint" style="margin-top:10px;">The Records Index lists where each record series lives and who is responsible; the Master File holds the documents themselves.</p>
      </div>
    </div>`;
}
const CORR_STATUSES = ["Open", "Actioned", "Closed", "Overdue"];
function renderAdminCorr(host) {
  const c = DATA.admin.correspondence;
  const now = new Date();
  const overdue = c.filter((r) => r[8] === "Overdue" || (r[6] && new Date(r[6]) < now && r[8] !== "Closed")).length;
  mountRegister(host, {
    title: "Correspondence Register", importKey: "admin_correspondence",
    hint: "Incoming and outgoing letters, notices and emails — and whether they've been dealt with.",
    stats: () => [
      statTile("Items", c.length, "This period", ""),
      statTile("Open", c.filter((r) => r[8] === "Open").length, "Awaiting action", ""),
      statTile("Overdue reply", overdue, "Past the response date", overdue ? "critical" : "good"),
      statTile("Incoming / Outgoing", c.filter((r) => r[1] === "Incoming").length + " / " + c.filter((r) => r[1] === "Outgoing").length, "", ""),
    ],
    columns: [{ label: "Ref." }, { label: "Dir." }, { label: "Date" }, { label: "Party" }, { label: "Subject" }, { label: "Response due" }, { label: "Owner" }, { label: "Status" }],
    rows: () => c,
    empty: "No correspondence recorded.",
    cell: (r) => {
      const late = r[6] && new Date(r[6]) < now && r[8] !== "Closed";
      return [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`,
        `<span class="pill ${r[1] === "Incoming" ? "neutral" : "brand"}">${esc(r[1])}</span>`, `<span class="mono">${esc(r[2])}</span>`,
        esc(r[3]), `<span style="min-width:200px;display:inline-block;">${esc(r[4])}</span>`,
        `<span class="mono" style="${late ? "color:var(--status-critical);font-weight:700;" : ""}">${esc(r[6])}</span>`, esc(r[7]), statusPill(r[8])];
    },
    manage: () => listEditor(ADMIN_EDITORS.correspondence()),
  });
}
function renderAdminDoa(host) {
  mountRegister(host, {
    title: "Delegation of Authority Matrix", importKey: "admin_doa",
    hint: "Who may approve what, and up to what value — the CPA's authorisation framework.",
    columns: [{ label: "Function / decision" }, { label: "Category" }, { label: "Threshold" }, { label: "Approver" }, { label: "Secondary" }, { label: "Reference" }],
    rows: () => DATA.admin.doa,
    empty: "No delegation lines recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span class="pill neutral">${esc(r[1])}</span>`,
      esc(r[2]), esc(r[3]), esc(r[4]) || "—", `<span class="mono" style="color:var(--ink-muted);">${esc(r[5])}</span>`],
    manage: () => listEditor(ADMIN_EDITORS.doa()),
  });
}
const POLICY_STATUSES = ["Draft", "Adopted", "Under Review", "Retired"];
function renderAdminPolicies(host) {
  const p = DATA.admin.policies;
  const now = new Date();
  const due = p.filter((r) => r[4] && new Date(r[4]) < now).length;
  mountRegister(host, {
    title: "Policies & SOPs", importKey: "admin_policies",
    hint: "The institutional policy framework — versions, adoption and review dates.",
    stats: () => [
      statTile("Policies", p.length, "On the register", ""),
      statTile("Adopted", p.filter((r) => r[6] === "Adopted").length, "In force", "good"),
      statTile("Draft / under review", p.filter((r) => ["Draft", "Under Review"].includes(r[6])).length, "Not yet in force", ""),
      statTile("Review overdue", due, "Past the review date", due ? "critical" : "good"),
    ],
    columns: [{ label: "Policy / SOP" }, { label: "Category" }, { label: "Version" }, { label: "Adopted" }, { label: "Review due" }, { label: "Owner" }, { label: "Status" }],
    rows: () => p,
    empty: "No policies recorded.",
    cell: (r) => {
      const late = r[4] && new Date(r[4]) < now;
      return [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span class="pill neutral">${esc(r[1])}</span>`,
        `<span class="mono">${esc(r[2])}</span>`, `<span class="mono">${esc(r[3]) || "—"}</span>`,
        `<span class="mono" style="${late ? "color:var(--status-critical);font-weight:700;" : ""}">${esc(r[4]) || "—"}</span>`, esc(r[5]), statusPill(r[6])];
    },
    manage: () => listEditor(ADMIN_EDITORS.policies()),
    extraTools: [`<button class="btn" data-policy-pdf type="button">Upload PDF</button>`],
    afterRender: (h) => {
      const b = h.querySelector("[data-policy-pdf]");
      if (b) b.onclick = () => attachmentsModal("admin_policies", null, "Policies & SOPs — PDF documents", {
        accept: "application/pdf,.pdf", label: "Upload a PDF",
        match: /\.pdf$|^application\/pdf$/i, matchMsg: "Please choose a PDF file.",
      });
    },
  });
}
const MEDIA = ["Physical", "Digital", "Both"];
const RECORD_STATUSES = ["Current", "Archived", "Disposed"];
function renderAdminRecords(host) {
  mountRegister(host, {
    title: "Institutional Records Index", importKey: "admin_records",
    hint: "Every record series — where it lives, who keeps it, and how long it's retained.",
    columns: [{ label: "Record series" }, { label: "Contents" }, { label: "Medium" }, { label: "Location" }, { label: "Custodian" }, { label: "Retention" }, { label: "Status" }],
    rows: () => DATA.admin.records,
    empty: "No record series recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span style="color:var(--ink-2);">${esc(r[1])}</span>`,
      `<span class="pill neutral">${esc(r[2])}</span>`, esc(r[3]), esc(r[4]), `<span class="mono">${esc(r[5])}</span>`, statusPill(r[6])],
    manage: () => listEditor(ADMIN_EDITORS.records()),
  });
}

/* ============ HR Centre ============ */
const HR_TABS = [
  { id: "overview", label: "Overview" },
  { id: "staff", label: "Staff" },
  { id: "positions", label: "Positions" },
  { id: "payroll", label: "Payroll" },
  { id: "records", label: "HR Records" },
];
const HR_PANELS = { overview: renderHrOverview, staff: renderHrStaff, positions: renderHrPositions, payroll: renderHrPayroll, records: renderHrRecords };
function renderHR() {
  const strip = $("hr-subtabs");
  strip.innerHTML = subtabStrip("hr", HR_TABS);
  wireSubtabs(strip);
  (HR_PANELS[SUBTAB.hr || "overview"] || renderHrOverview)($("hr-body"));
}
function renderHrOverview(host) {
  const s = DATA.hr.staff, pos = DATA.hr.positions, pay = DATA.hr.payroll;
  const active = s.filter((r) => r[7] === "Active" || r[7] === "On leave");
  const vac = pos.filter((r) => r[5] === "Vacant").length;
  const latest = pay[pay.length - 1];
  const byType = ["Permanent", "Fixed-term", "Seasonal", "Contractor"].map((t) => ({ t, n: active.filter((r) => r[3] === t).length })).filter((x) => x.n);
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Active staff", active.length, `${s.filter((r) => r[7] === "On leave").length} on leave`, "")}
      ${statTile("Positions", pos.length, `${vac} vacant`, vac ? "warning" : "good")}
      ${statTile("Latest payroll (net)", latest ? fmtR(latest[4]) : "—", latest ? `${esc(latest[0])} · ${esc(latest[7])}` : "No runs recorded", latest && latest[7] === "Paid" ? "good" : "warning")}
      ${statTile("Permanent share", active.length ? fmtPct(active.filter((r) => r[3] === "Permanent").length / active.length * 100) : "—", "of the active workforce", "")}
    </div>
    <div class="grid grid-2" style="margin-top:16px;">
      <div class="card">
        <div class="card-head"><h3>Workforce composition</h3></div>
        ${byType.length ? barRows(byType.map((x) => ({ label: x.t, value: x.n, max: Math.max(1, ...byType.map((y) => y.n)) })),
          { fmtVal: (it) => it.value + "" }) : `<p class="muted">No active staff recorded.</p>`}
      </div>
      <div class="card">
        <div class="card-head"><h3>HR documents</h3>
          <button class="btn view-ok" data-goto="#/v/hr/records" type="button">Open HR Records</button></div>
        <dl class="kv">
          <dt>Employment contracts</dt><dd>Filed per staff member in HR Records</dd>
          <dt>HR policy</dt><dd>${esc((DATA.admin.policies.find((r) => r[1] === "HR") || [null, null, null, null, null, null, "not yet drafted"])[6])}</dd>
          <dt>Master File — HR</dt><dd>${(DATA.masterFile.find((m) => m[1] === "HR") || [null, null, null, 0])[3]}% complete</dd>
        </dl>
      </div>
    </div>`;
}
const EMP_TYPES = ["Permanent", "Fixed-term", "Seasonal", "Contractor"];
const STAFF_STATUSES = ["Active", "On leave", "Exited"];
function renderHrStaff(host) {
  const s = DATA.hr.staff;
  mountRegister(host, {
    title: "Staff Register", importKey: "hr_staff",
    hint: "Everyone the CPA employs or contracts — role, employment basis and status.",
    stats: () => [
      statTile("On the register", s.length, "All records", ""),
      statTile("Active", s.filter((r) => r[7] === "Active").length, "Currently working", "good"),
      statTile("On leave", s.filter((r) => r[7] === "On leave").length, "", ""),
      statTile("Exited", s.filter((r) => r[7] === "Exited").length, "Historic", ""),
    ],
    columns: [{ label: "Ref." }, { label: "Name" }, { label: "Position" }, { label: "Type" }, { label: "Start" }, { label: "Reports to" }, { label: "Band" }, { label: "Status" }],
    rows: () => s,
    empty: "No staff recorded.",
    cell: (r) => [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`, `<span style="font-weight:600;">${esc(r[1])}</span>`,
      esc(r[2]), `<span class="pill neutral">${esc(r[3])}</span>`, `<span class="mono">${esc(r[4])}</span>`, esc(r[5]), `<span class="mono">${esc(r[6])}</span>`, statusPill(r[7])],
    manage: () => listEditor(HR_EDITORS.staff()),
  });
}
const POS_STATUSES = ["Filled", "Vacant", "Frozen"];
function renderHrPositions(host) {
  const p = DATA.hr.positions;
  const hc = p.reduce((s, r) => s + (r[5] === "Filled" ? (+r[4] || 0) : 0), 0);
  mountRegister(host, {
    title: "Positions & Organogram", importKey: "hr_positions",
    hint: "The establishment — every position, who it reports to, and whether it's filled.",
    stats: () => [
      statTile("Positions", p.length, "In the establishment", ""),
      statTile("Filled", p.filter((r) => r[5] === "Filled").length, `${hc} budgeted heads`, "good"),
      statTile("Vacant", p.filter((r) => r[5] === "Vacant").length, "To recruit", p.filter((r) => r[5] === "Vacant").length ? "warning" : "good"),
      statTile("Frozen", p.filter((r) => r[5] === "Frozen").length, "On hold", ""),
    ],
    columns: [{ label: "Position" }, { label: "Department" }, { label: "Reports to" }, { label: "Incumbent" }, { label: "Heads", cls: "num" }, { label: "Status" }],
    rows: () => p,
    empty: "No positions recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, esc(r[1]), esc(r[2]), esc(r[3]) || "—",
      `<span class="mono">${esc(r[4])}</span>`, statusPill(r[5])],
    manage: () => listEditor(HR_EDITORS.positions()),
  });
}
const PAYROLL_STATUSES = ["Draft", "Approved", "Paid"];
function renderHrPayroll(host) {
  const p = DATA.hr.payroll;
  const ytd = p.filter((r) => r[7] === "Paid").reduce((s, r) => s + (+r[4] || 0), 0);
  mountRegister(host, {
    title: "Payroll Summaries", importKey: "hr_payroll",
    hint: "Monthly payroll totals and the statutory references — not individual pay slips.",
    stats: () => [
      statTile("Runs recorded", p.length, "This year", ""),
      statTile("Net paid (YTD)", fmtR(ytd), p.filter((r) => r[7] === "Paid").length + " runs settled", "good"),
      statTile("Awaiting approval", p.filter((r) => r[7] === "Draft").length, "Draft runs", p.filter((r) => r[7] === "Draft").length ? "warning" : "good"),
      statTile("Latest headcount", p.length ? p[p.length - 1][1] : 0, "On the last run", ""),
    ],
    columns: [{ label: "Period" }, { label: "Heads", cls: "num" }, { label: "Gross", cls: "num" }, { label: "Deductions", cls: "num" }, { label: "Net", cls: "num" }, { label: "PAYE ref" }, { label: "UIF ref" }, { label: "Status" }],
    rows: () => p,
    empty: "No payroll runs recorded.",
    cell: (r) => [`<span class="mono" style="font-weight:600;">${esc(r[0])}</span>`, `<span class="mono">${esc(r[1])}</span>`,
      `<span class="mono">${(+r[2] || 0).toLocaleString()}</span>`, `<span class="mono">${(+r[3] || 0).toLocaleString()}</span>`,
      `<span class="mono">${(+r[4] || 0).toLocaleString()}</span>`, `<span class="mono">${esc(r[5])}</span>`, `<span class="mono">${esc(r[6])}</span>`, statusPill(r[7])],
    manage: () => listEditor(HR_EDITORS.payroll()),
  });
}
function renderHrRecords(host) {
  mountFileList(host, "hr", null, "HR Records",
    "Employment contracts, the HR policy, leave records, disciplinary records and the organogram.");
}

const ASSET_TABS = [
  { id: "parcels", label: "Land Parcels" },
  { id: "allocations", label: "Allocations" },
  { id: "leases", label: "Leases" },
  { id: "permits", label: "Permits" },
  { id: "infrastructure", label: "Infrastructure" },
  { id: "register", label: "Asset Register" },
  { id: "maintenance", label: "Maintenance" },
];
const ASSET_PANELS = {
  parcels: renderAssetParcels, allocations: renderAssetAllocations, leases: renderAssetLeases,
  permits: renderAssetPermits, infrastructure: renderAssetInfra, register: renderAssetRegister, maintenance: renderAssetMaint,
};
function renderAssets() {
  const strip = $("assets-subtabs");
  strip.innerHTML = subtabStrip("assets", ASSET_TABS);
  wireSubtabs(strip);
  const cur = SUBTAB.assets || "parcels";
  (ASSET_PANELS[cur] || renderAssetParcels)($("assets-body"));
}
function renderAssetParcels(host) {
  const a = DATA.assets;
  const active = a.land.filter((r) => r[4] === "Active").length;
  mountRegister(host, {
    title: "Land Parcels", importKey: "land",
    hint: "The registered portions that make up the CPA's land holding.",
    stats: () => [
      statTile("Parcels", a.land.length, (+DATA.cpa.landExtent || 0).toLocaleString() + " ha total", ""),
      statTile("Actively used", active + " / " + a.land.length, "", "good"),
      statTile("Under renewal", a.land.filter((r) => r[4] === "Under Renewal").length, "See Leases / Action Tracker", "warning"),
      statTile("Vacant / disputed", a.land.filter((r) => ["Vacant", "Disputed"].includes(r[4])).length, "", ""),
    ],
    columns: [{ label: "Portion" }, { label: "Primary use" }, { label: "Extent (ha)", cls: "num" }, { label: "Lease / tenure" }, { label: "Status" }],
    rows: () => a.land,
    empty: "No land parcels recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, esc(r[1]), `<span class="mono">${(+r[2] || 0).toLocaleString()}</span>`,
      `<span style="color:var(--ink-2);">${esc(r[3])}</span>`, statusPill(r[4])],
    manage: editLand,
  });
}
function renderAssetAllocations(host) {
  const alloc = DATA.assets.allocations || [];
  mountRegister(host, {
    title: "Land Allocated to Beneficiaries", importKey: "allocations",
    hint: "Residential, cropping and grazing allocations to members and groups.",
    stats: () => [
      statTile("Allocations", alloc.length, "On record", ""),
      statTile("Area allocated", alloc.reduce((s, r) => s + (+r[3] || 0), 0).toLocaleString() + " ha", "", ""),
      statTile("Active", alloc.filter((r) => r[6] === "Active").length, "", "good"),
      statTile("Pending / disputed", alloc.filter((r) => ["Pending", "Under Dispute"].includes(r[6])).length, "", alloc.filter((r) => ["Pending", "Under Dispute"].includes(r[6])).length ? "warning" : "good"),
    ],
    columns: [{ label: "Beneficiary / household" }, { label: "Portion" }, { label: "Purpose" }, { label: "Area (ha)", cls: "num" }, { label: "Allocated on" }, { label: "Agreement ref." }, { label: "Status" }],
    rows: () => alloc,
    empty: "No allocations recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, esc(r[1]), `<span style="color:var(--ink-2);">${esc(r[2])}</span>`,
      `<span class="mono">${(+r[3] || 0).toLocaleString()}</span>`, `<span class="mono">${esc(r[4])}</span>`, `<span class="mono">${esc(r[5])}</span>`, statusPill(r[6])],
    manage: editAllocations,
  });
}
function renderAssetLeases(host) {
  const leases = DATA.assets.leases || [];
  const alert = leases.filter((r) => ["Expiring Soon", "Expired", "Under Negotiation"].includes(r[7])).length;
  mountRegister(host, {
    title: "Land Leases", importKey: "leases",
    hint: "Third parties leasing CPA land, the term and the annual rental due.",
    stats: () => [
      statTile("Leases", leases.length, "On record", ""),
      statTile("Active", leases.filter((r) => r[7] === "Active").length, "", "good"),
      statTile("Need attention", alert, "Expiring / expired / negotiating", alert ? "warning" : "good"),
      statTile("Annual rental", fmtR(leases.filter((r) => r[7] === "Active").reduce((s, r) => s + (+r[6] || 0), 0)), "From active leases", ""),
    ],
    columns: [{ label: "Lessee / party" }, { label: "Portion" }, { label: "Land use" }, { label: "Area (ha)", cls: "num" }, { label: "Term" }, { label: "Annual rental", cls: "num" }, { label: "Status" }],
    rows: () => leases,
    empty: "No leases recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, esc(r[1]), `<span style="color:var(--ink-2);">${esc(r[2])}</span>`,
      `<span class="mono">${(+r[3] || 0).toLocaleString()}</span>`, `<span class="mono">${esc(r[4])} – ${esc(r[5])}</span>`,
      `<span class="mono">${(+r[6] || 0).toLocaleString()}</span>`, statusPill(r[7])],
    manage: editLeases,
  });
}
function permitActionsHtml(r, idx) {
  const stage = r[10] || "Not Started";
  const btns = [];
  if ((r[3] || "Other") === "Timber") {
    btns.push(`<button type="button" class="btn small" data-permit-app="${idx}">Application form</button>`);
    if (stage === "Under Verification" || stage === "Application Submitted") {
      btns.push(`<button type="button" class="btn small good" data-permit-issue="${idx}">Approve &amp; issue</button>`);
    }
    if (stage === "Issued") {
      btns.push(`<button type="button" class="btn small" data-permit-cert="${idx}">Certificate (Word)</button>`);
      btns.push(`<button type="button" class="btn small" data-permit-print="${idx}">Print / PDF</button>`);
      btns.push(`<button type="button" class="btn small${r[13] ? " active" : ""}" data-permit-email="${idx}">${r[13] ? "Re-email" : "Email applicant"}</button>`);
    }
  }
  return `<span style="display:flex;flex-wrap:wrap;gap:4px;">${btns.join("")}</span>`;
}
function renderAssetPermits(host) {
  const p = DATA.assets.permits;
  const timber = p.filter((r) => (r[3] || "Other") === "Timber");
  const pending = timber.filter((r) => ["Application Submitted", "Under Verification"].includes(r[10])).length;
  const issued = timber.filter((r) => r[10] === "Issued").length;
  mountRegister(host, {
    title: "Permits & Licences", importKey: "permits",
    hint: "Water use, grazing, environmental and other regulatory authorisations — plus the full Timber permit application-to-issuance workflow.",
    stats: timber.length ? () => [
      statTile("Timber permits", timber.length, "Total on record", ""),
      statTile("Awaiting verification", pending, "Applications to review", pending ? "warning" : "good"),
      statTile("Issued", issued, "Active timber permits", ""),
      statTile("Docs attached", timber.filter((r) => docCount("permit-application", r._id)).length, "Application forms uploaded", ""),
    ] : null,
    columns: [{ label: "Permit / licence" }, { label: "Commodity" }, { label: "Applicant" }, { label: "Valid until" }, { label: "Stage" }, { label: "Status" }, { label: "Docs" }, { label: "Actions" }],
    rows: () => p,
    empty: "No permits recorded.",
    cell: (r) => [
      `<span style="font-weight:600;">${esc(r[0] || r[11] || "—")}</span>`,
      esc(r[3] || "Other"),
      esc(r[4] || "—"),
      `<span class="mono">${esc(r[1])}</span>`,
      `<span class="pill">${esc(r[10] || "Not Started")}</span>`,
      statusPill(r[2]),
      docChip("permit-application", r._id, "Application documents"),
      permitActionsHtml(r, p.indexOf(r)),
    ],
    manage: editPermits,
  });
  wireDocChips(host, p, (r) => r[0] || r[4] || "Permit");
  host.querySelectorAll("[data-permit-app]").forEach((b) => (b.onclick = () => {
    const idx = +b.dataset.permitApp;
    p[idx].__index = idx;
    downloadPermitApplication(p[idx]);
  }));
  host.querySelectorAll("[data-permit-issue]").forEach((b) => (b.onclick = () => issuePermit(+b.dataset.permitIssue)));
  host.querySelectorAll("[data-permit-cert]").forEach((b) => (b.onclick = () => downloadPermitCertificate(p[+b.dataset.permitCert], false)));
  host.querySelectorAll("[data-permit-print]").forEach((b) => (b.onclick = () => downloadPermitCertificate(p[+b.dataset.permitPrint], true)));
  host.querySelectorAll("[data-permit-email]").forEach((b) => (b.onclick = () => emailPermitToApplicant(+b.dataset.permitEmail)));
}
const INFRA_TYPES = ["Water", "Roads", "Buildings", "Fencing", "Energy", "Other"];
const CONDITIONS = ["Good", "Fair", "Poor", "Non-functional"];
function renderAssetInfra(host) {
  const inf = DATA.assets.infrastructure || [];
  const poor = inf.filter((r) => ["Poor", "Non-functional"].includes(r[5])).length;
  mountRegister(host, {
    title: "Infrastructure", importKey: "infrastructure",
    hint: "Fixed improvements on the land — water, roads, buildings, fencing, energy.",
    stats: () => [
      statTile("Assets", inf.length, "Fixed improvements", ""),
      statTile("Replacement value", fmtR(inf.reduce((s, r) => s + (+r[4] || 0), 0)), "Total on record", ""),
      statTile("Poor / non-functional", poor, "Needs capital attention", poor ? "critical" : "good"),
      statTile("Water infrastructure", inf.filter((r) => r[1] === "Water").length, "Boreholes, tanks, reticulation", ""),
    ],
    columns: [{ label: "Asset" }, { label: "Type" }, { label: "Location" }, { label: "Installed", cls: "num" }, { label: "Value", cls: "num" }, { label: "Condition" }, { label: "Status" }],
    rows: () => inf,
    empty: "No infrastructure recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span class="pill neutral">${esc(r[1])}</span>`, esc(r[2]),
      `<span class="mono">${esc(r[3] || "")}</span>`, `<span class="mono">${(+r[4] || 0).toLocaleString()}</span>`, statusPill(r[5]), `<span style="color:var(--ink-2);">${esc(r[6])}</span>`],
    manage: () => listEditor(ASSET_EDITORS.infrastructure()),
  });
}
function renderAssetRegister(host) {
  const m = DATA.assets.movable;
  const held = m.filter((r) => !ASSET_GONE.includes(r[14]));
  const gadget = (r) => r[3] === "ICT & gadgets";
  const noSerial = (r) => gadget(r) && !r[7] && !ASSET_GONE.includes(r[14]);
  const serialCount = new Map();
  m.forEach((r) => { const k = assetSerialKey(r[7]); if (k) serialCount.set(k, (serialCount.get(k) || 0) + 1); });
  const dupSerial = (r) => (serialCount.get(assetSerialKey(r[7])) || 0) > 1;
  const value = held.reduce((s, r) => s + (+r[11] || 0), 0);
  const items = held.reduce((s, r) => s + (+r[1] || 0), 0);
  mountRegister(host, {
    title: "Asset Register", importKey: "movable",
    hint: "Every asset the CPA owns — administration, office furniture and equipment, ICT gadgets (laptops, phones, tablets, printers), vehicles, plant and tools. Record each gadget on its own line with its serial number.",
    stats: () => [
      statTile("Assets held", items, `${held.length} line${held.length === 1 ? "" : "s"} · excl. lost / disposed`, ""),
      statTile("Recorded value", fmtR(value), "Cost of assets held", ""),
      statTile("Gadgets", held.filter(gadget).reduce((s, r) => s + (+r[1] || 0), 0), `${m.filter(noSerial).length} without a serial no.`, m.some(noSerial) ? "warning" : "good"),
      statTile("Lost / stolen", m.filter((r) => r[14] === "Lost / stolen").length, "Report and follow up", m.some((r) => r[14] === "Lost / stolen") ? "critical" : "good"),
    ],
    columns: [{ label: "Asset no." }, { label: "Item" }, { label: "Category" }, { label: "Serial no." }, { label: "Qty", cls: "num" },
      { label: "Location / custodian" }, { label: "Purchased" }, { label: "Cost", cls: "num" }, { label: "Condition" }, { label: "Status" }, { label: "" }],
    rows: () => m,
    empty: "No assets recorded yet — add each item, or import a spreadsheet.",
    cell: (r) => [
      `<span class="mono">${esc(r[4] || "—")}</span>`,
      `<span style="font-weight:600;">${esc(r[0])}</span>${r[5] || r[6] ? `<div class="hint">${esc([r[5], r[6]].filter(Boolean).join(" "))}</div>` : ""}`,
      r[3] ? `<span class="pill neutral">${esc(r[3])}</span>` : '<span class="hint">—</span>',
      r[7] ? `<span class="mono">${esc(r[7])}</span>${dupSerial(r) ? '<div class="hint" style="color:var(--status-critical);">duplicate serial</div>' : ""}`
        : gadget(r) ? '<span class="hint" style="color:var(--status-warning);">missing</span>' : '<span class="hint">—</span>',
      `<span class="mono">${esc(r[1])}</span>`,
      `${esc(r[8] || "")}${r[9] ? `<div class="hint">${esc(r[9])}</div>` : ""}`,
      `<span class="mono">${esc(r[10] || "")}</span>`,
      r[11] === "" || r[11] == null ? '<span class="hint">—</span>' : `<span class="mono">${esc(fmtR(+r[11] || 0))}</span>`,
      `<span style="color:var(--ink-2);">${esc(r[2] || "")}</span>`,
      r[14] ? statusPill(r[14]) : '<span class="hint">—</span>',
      CAN_EDIT ? `<button type="button" class="btn small" data-asset-edit="${m.indexOf(r)}" title="Edit this asset">Edit</button>` : "",
    ],
    manage: editMovable,
    addNew: { label: "Add asset", editor: ASSET_EDITOR },
    bulkKey: "asset-register", section: "movable",
    search: "Search item, category, asset no., serial no., custodian…",
    toggles: [
      { key: "gadget", label: "Gadgets", test: gadget },
      { key: "noserial", label: "Gadgets without serial no.", test: noSerial },
      { key: "dup", label: "Duplicate serial no.", test: dupSerial },
    ],
    rerender: () => renderAssetRegister(host),
    afterRender: (h) => h.querySelectorAll("[data-asset-edit]").forEach((b) => (b.onclick = () => editAssetRow(m[+b.dataset.assetEdit]))),
  });
}
const MAINT_STATUSES = ["Scheduled", "In Progress", "Completed", "Overdue"];
function renderAssetMaint(host) {
  const mx = DATA.assets.maintenance || [];
  const now = new Date();
  const overdue = mx.filter((r) => r[7] !== "Completed" && r[3] && new Date(r[3]) < now).length;
  mountRegister(host, {
    title: "Maintenance Plan", importKey: "asset_maintenance",
    hint: "Planned and completed maintenance across infrastructure and movable assets.",
    stats: () => [
      statTile("Tasks", mx.length, "This cycle", ""),
      statTile("Completed", mx.filter((r) => r[7] === "Completed").length, "Closed out", "good"),
      statTile("Overdue", overdue, "Past the scheduled date", overdue ? "critical" : "good"),
      statTile("Planned spend", fmtR(mx.filter((r) => r[7] !== "Completed").reduce((s, r) => s + (+r[5] || 0), 0)), "Outstanding tasks", ""),
    ],
    columns: [{ label: "Asset" }, { label: "Kind" }, { label: "Task" }, { label: "Scheduled" }, { label: "Completed" }, { label: "Cost", cls: "num" }, { label: "Responsible" }, { label: "Status" }],
    rows: () => mx,
    empty: "No maintenance tasks recorded.",
    cell: (r) => {
      const late = r[7] !== "Completed" && r[3] && new Date(r[3]) < now;
      return [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span class="pill neutral">${esc(r[1])}</span>`,
        `<span style="min-width:180px;display:inline-block;">${esc(r[2])}</span>`,
        `<span class="mono" style="${late ? "color:var(--status-critical);font-weight:700;" : ""}">${esc(r[3])}</span>`,
        `<span class="mono">${esc(r[4])}</span>`, `<span class="mono">${(+r[5] || 0).toLocaleString()}</span>`, esc(r[6]), statusPill(r[7])];
    },
    manage: () => listEditor(ASSET_EDITORS.maintenance()),
  });
}

const FIN_TABS = [
  { id: "budget", label: "Budget" },
  { id: "transactions", label: "Transactions" },
  { id: "bills", label: "Bills" },
  { id: "quotes", label: "Quotations" },
  { id: "requisitions", label: "Requisitions" },
  { id: "pos", label: "Purchase Orders" },
  { id: "grn", label: "Goods/Services Received" },
  { id: "contracts", label: "Contracts" },
  { id: "suppliers", label: "Suppliers" },
  { id: "payments", label: "Payments" },
  { id: "bankrecon", label: "Bank Reconciliations" },
  { id: "close", label: "Month-End Close" },
  { id: "afs", label: "Annual Financial Statements" },
  { id: "memberpay", label: "Members' Remuneration" },
  { id: "bva", label: "Budget vs Actual" },
  { id: "compliance", label: "Procurement Compliance" },
];
const FIN_PANELS = {
  budget: renderFinBudget, transactions: renderFinTransactions, bills: renderFinBills, quotes: renderFinQuotes,
  requisitions: renderFinRequisitions, pos: renderFinPOs, grn: renderFinGrn, contracts: renderFinContracts,
  suppliers: renderFinSuppliers, payments: renderFinPayments, bankrecon: renderFinBankRecon, close: renderFinClose,
  afs: renderFinAfs, memberpay: renderFinMemberPay,
  bva: renderFinBVA, compliance: renderFinCompliance,
};
function renderFinance() {
  const strip = $("finance-subtabs");
  strip.innerHTML = subtabStrip("finance", FIN_TABS);
  wireSubtabs(strip);
  const cur = SUBTAB.finance || "budget";
  (FIN_PANELS[cur] || renderFinBudget)($("finance-body"));
}

/* actual spend per category: the entered YTD figure is authoritative; when a
   category has no entered actual we roll it up from the transactions ledger. */
function categoryActual(name) {
  const cat = DATA.finance.categories.find((c) => c[0] === name);
  const entered = cat ? +cat[2] || 0 : 0;
  if (entered) return entered;
  return (DATA.finProc.transactions || [])
    .filter((t) => t[2] === name && t[3] === "Expense")
    .reduce((s, t) => s + (+t[4] || 0), 0);
}
function ledgerByCategory(name) {
  return (DATA.finProc.transactions || [])
    .filter((t) => t[2] === name && t[3] === "Expense")
    .reduce((s, t) => s + (+t[4] || 0), 0);
}

function renderFinBudget(host) {
  const f = DATA.finance;
  const netYtd = f.ytdIncomeActual - f.ytdExpActual;
  const pctOf = (a, b) => (b ? fmtPct(a / b * 100) : "0%");
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Annual Budget", fmtR(f.annualBudget), "Total planned expenditure", "")}
      ${statTile("YTD Income", fmtR(f.ytdIncomeActual), pctOf(f.ytdIncomeActual, f.ytdIncomeBudget) + " of YTD budget", f.ytdIncomeActual >= f.ytdIncomeBudget * 0.9 ? "good" : "warning")}
      ${statTile("YTD Expenditure", fmtR(f.ytdExpActual), pctOf(f.ytdExpActual, f.ytdExpBudget) + " of YTD budget", f.ytdExpActual <= f.ytdExpBudget ? "good" : "warning")}
      ${statTile("Cash Balance", fmtR(f.cashBalance), (netYtd >= 0 ? "+" : "") + fmtR(netYtd) + " YTD net position", netYtd >= 0 ? "good" : "critical")}
    </div>
    <div class="split split-finance" style="margin-top:14px;">
      <div class="card">
        <div class="card-head"><h3>Cash Balance — Trailing 12 Months</h3>${CAN_EDIT ? `<button class="btn" id="fin-edit-figures" type="button">Edit figures</button>` : ""}</div>
        <div id="finance-line" class="chart-wrap"></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Budget Used by Category</h3>
          <span style="display:flex;gap:6px;">
            ${CAN_EDIT ? `<button class="btn" id="fin-import-cats" type="button">Import</button><button class="btn" id="fin-manage-cats" type="button">Manage</button>` : ""}
          </span></div>
        <div id="finance-bars"></div>
      </div>
    </div>`;
  lineChart("finance-line", f.cashMonths, f.cashTrend);
  $("finance-bars").innerHTML = f.categories.length ? barRows(
    f.categories.map(([name, budget]) => {
      const actual = categoryActual(name);
      return { label: name, value: actual, max: budget || 1,
        cls: budget && actual / budget > 1 ? "critical" : budget && actual / budget < 0.4 ? "warning" : "" };
    }),
    { fmtVal: (it) => (it.max ? fmtPct(it.value / it.max * 100) : "—") }
  ) : `<p class="muted">No budget categories recorded.</p>`;
  const ef = host.querySelector("#fin-edit-figures"); if (ef) ef.onclick = editFinanceFigures;
  const mc = host.querySelector("#fin-manage-cats"); if (mc) mc.onclick = editCategories;
  const ic = host.querySelector("#fin-import-cats"); if (ic) ic.onclick = () => importModal(IMPORT.categories);
}

const TXN_TYPES = ["Income", "Expense"];
function renderFinTransactions(host) {
  const t = DATA.finProc.transactions;
  const inc = t.filter((r) => r[3] === "Income").reduce((s, r) => s + (+r[4] || 0), 0);
  const exp = t.filter((r) => r[3] === "Expense").reduce((s, r) => s + (+r[4] || 0), 0);
  const unrec = t.filter((r) => !r[7]).length;
  mountRegister(host, {
    title: "Transactions Ledger", importKey: "fin_transactions",
    hint: "Every receipt and payment. Expense rows feed Budget vs Actual by category.",
    stats: () => [
      statTile("Income (ledger)", fmtR(inc), t.filter((r) => r[3] === "Income").length + " receipts", "good"),
      statTile("Expenditure (ledger)", fmtR(exp), t.filter((r) => r[3] === "Expense").length + " payments", ""),
      statTile("Net", fmtR(inc - exp), inc - exp >= 0 ? "surplus" : "deficit", inc - exp >= 0 ? "good" : "critical"),
      statTile("Unreconciled", unrec, "Not yet matched to the bank", unrec ? "warning" : "good"),
    ],
    columns: [{ label: "Date" }, { label: "Description" }, { label: "Category" }, { label: "Type" }, { label: "Amount", cls: "num" }, { label: "Method" }, { label: "Ref." }, { label: "Rec." }],
    rows: () => t,
    empty: "No transactions captured.",
    cell: (r) => [`<span class="mono">${esc(r[0])}</span>`, `<span style="font-weight:600;">${esc(r[1])}</span>`, esc(r[2]),
      `<span class="pill ${r[3] === "Income" ? "good" : "neutral"}">${esc(r[3])}</span>`,
      `<span class="mono">${(+r[4] || 0).toLocaleString()}</span>`, esc(r[5]), `<span class="mono">${esc(r[6])}</span>`,
      r[7] ? '<span class="pill good">✓</span>' : '<span class="pill warning">—</span>'],
    manage: () => listEditor(FIN_EDITORS.transactions()),
  });
}
/* Municipal rates, Eskom, water and other recurring bills — distinct from the
   Transactions ledger (money that's already moved): a bill is an outstanding
   obligation, tracked with the scanned/PDF bill attached until it's paid
   down. Outstanding is always amount − amount_paid, never typed by hand, so
   it can't drift out of sync with what's actually been paid. */
const BILL_TYPES = ["Municipality (Rates & Taxes)", "Eskom (Electricity)", "Water", "Sewerage", "Refuse", "Telecoms", "Insurance", "Other"];
const BILL_STATUSES = ["Outstanding", "Partially Paid", "Paid", "Disputed"];
function billOutstanding(r) { return Math.max(0, (+r[6] || 0) - (+r[7] || 0)); }
/* Two independently-tracked evidence slots per bill, same pattern as the
   Resolutions register's "signed resolution" / "attendance register" chips:
   the bill itself, and — once it's been paid — the proof of payment. */
function billDocCellHtml(refId) {
  const doc = docCount("bill", refId);
  const pop = docCount("bill-pop", refId);
  const chip = (kind, n, label) => `<button type="button" class="doc-chip${n ? "" : " missing"}"
      data-bill-${kind}="${esc(refId)}" title="${label}${n ? ` — ${n} file${n > 1 ? "s" : ""} attached` : " — missing"}"
      aria-label="${label}${n ? "" : ", missing"}">${CLIP}${n ? `<span>${n}</span>` : ""}</button>`;
  return `<div class="row-actions doc-chips">
    ${chip("doc", doc, "Bill document")}
    ${chip("pop", pop, "Proof of payment")}
  </div>`;
}
function renderFinBills(host) {
  const rows = DATA.finProc.bills || [];
  const now = new Date();
  const outstandingTotal = rows.reduce((s, r) => s + billOutstanding(r), 0);
  const overdue = rows.filter((r) => billOutstanding(r) > 0 && r[5] && new Date(r[5]) < now).length;
  const missingDoc = rows.filter((r) => docCount("bill", r._id) === 0).length;
  const missingPop = rows.filter((r) => (+r[7] || 0) > 0 && docCount("bill-pop", r._id) === 0).length;
  mountRegister(host, {
    title: "Bills", importKey: "fin_bills",
    hint: "Municipality, Eskom, water and other recurring bills — attach the scanned/PDF bill and, once it's paid, the "
      + "proof of payment, and track what's still owed. “Outstanding” is worked out from Amount − Paid to date, so it "
      + "always matches what you've actually paid.",
    stats: () => [
      statTile("Bills on file", rows.length, "", ""),
      statTile("Total outstanding", fmtR(outstandingTotal), "Across all bills", outstandingTotal ? "warning" : "good"),
      statTile("Overdue", overdue, "Past the due date, still owing", overdue ? "critical" : "good"),
      statTile("Missing the bill document", missingDoc, "No file attached", missingDoc ? "warning" : "good"),
      statTile("Missing proof of payment", missingPop, "Paid something, no POP attached", missingPop ? "warning" : "good"),
    ],
    columns: [{ label: "Bill" }, { label: "Provider" }, { label: "Account no." }, { label: "Bill date" }, { label: "Due" },
      { label: "Amount", cls: "num" }, { label: "Outstanding", cls: "num" }, { label: "Status" }, { label: "Added" }, { label: "Documents" }],
    rows: () => rows,
    empty: "No bills recorded — upload a municipality, Eskom or water bill to get started.",
    cell: (r) => {
      const out = billOutstanding(r);
      const late = out > 0 && r[5] && new Date(r[5]) < now;
      return [`<span class="pill neutral">${esc(r[1])}</span>`, `<span style="font-weight:600;">${esc(r[2]) || "—"}</span>`,
        `<span class="mono" style="color:var(--ink-muted);">${esc(r[3])}</span>`, `<span class="mono">${esc(r[4]) || "—"}</span>`,
        `<span class="mono" style="${late ? "color:var(--status-critical);font-weight:700;" : ""}">${esc(r[5]) || "—"}</span>`,
        `<span class="mono">${fmtR(+r[6] || 0)}</span>`,
        `<span class="mono" style="${out ? "font-weight:700;" : ""}">${fmtR(out)}</span>`,
        statusPill(late ? "Overdue" : r[8]), `<span class="hint">${esc((r[10] || "").slice(0, 10))}</span>`, billDocCellHtml(r._id)];
    },
    manage: () => listEditor(FIN_EDITORS.bills()),
    afterRender: (h) => {
      h.querySelectorAll("[data-bill-doc]").forEach((b) => (b.onclick = () => {
        const r = rows.find((x) => String(x._id) === b.dataset.billDoc);
        attachmentsModal("bill", r._id, "Bill — " + (r[2] || r[1]), {
          accept: "application/pdf,.pdf,image/*", label: "Upload the bill (PDF or photo)",
          match: /\.(pdf|jpe?g|png|heic|webp)$|^(application\/pdf|image\/)/i, matchMsg: "Please choose a PDF or an image.",
        });
      }));
      h.querySelectorAll("[data-bill-pop]").forEach((b) => (b.onclick = () => {
        const r = rows.find((x) => String(x._id) === b.dataset.billPop);
        attachmentsModal("bill-pop", r._id, "Proof of payment — " + (r[2] || r[1]), {
          accept: "application/pdf,.pdf,image/*", label: "Upload proof of payment (PDF or photo)",
          match: /\.(pdf|jpe?g|png|heic|webp)$|^(application\/pdf|image\/)/i, matchMsg: "Please choose a PDF or an image.",
        });
      }));
    },
  });
}
/* Shared single-attachment doc chip for the six registers below — same visual
   as billDocCellHtml's chips, generalized since each of these needs exactly
   one evidence slot (unlike Bills' bill+POP pair). */
function docChip(section, refId, label) {
  const n = docCount(section, refId);
  return `<button type="button" class="doc-chip${n ? "" : " missing"}"
    data-doc-chip="${esc(section)}::${esc(refId)}" title="${esc(label)}${n ? ` — ${n} file${n > 1 ? "s" : ""} attached` : " — missing"}"
    aria-label="${esc(label)}${n ? "" : ", missing"}">${CLIP}${n ? `<span>${n}</span>` : ""}</button>`;
}
function wireDocChips(host, rows, labelFor) {
  host.querySelectorAll("[data-doc-chip]").forEach((b) => (b.onclick = () => {
    const sep = b.dataset.docChip.indexOf("::");
    const section = b.dataset.docChip.slice(0, sep), refId = b.dataset.docChip.slice(sep + 2);
    const r = rows.find((x) => String(x._id) === refId);
    if (r) attachmentsModal(section, r._id, labelFor(r), {
      accept: "application/pdf,.pdf,image/*", label: "Upload (PDF or photo)",
      match: /\.(pdf|jpe?g|png|heic|webp)$|^(application\/pdf|image\/)/i, matchMsg: "Please choose a PDF or an image.",
    });
  }));
}

/* Quotations — competitive-sourcing evidence per requisition (item 3.3 of a
   typical FINCOM agenda). Multiple quotes share one requisition_ref; one is
   marked "selected". */
function renderFinQuotes(host) {
  const rows = DATA.finProc.quotes || [];
  const byReq = {};
  rows.forEach((r) => { if ((r[0] || "").trim()) (byReq[r[0]] ||= []).push(r); });
  const reqRefs = Object.keys(byReq);
  const under3 = reqRefs.filter((k) => byReq[k].length < 3).length;
  const noSelection = reqRefs.filter((k) => !byReq[k].some((r) => r[5])).length;
  mountRegister(host, {
    title: "Quotations", importKey: "fin_quotes",
    hint: "Competitive sourcing evidence — record every quote obtained for a requisition (aim for at least 3) and mark the one selected. Attach the quote document itself.",
    stats: () => [
      statTile("Quotes on file", rows.length, "", ""),
      statTile("Requisitions quoted", reqRefs.length, "Distinct requisition refs", ""),
      statTile("Fewer than 3 quotes", under3, "Below the usual SCM minimum", under3 ? "warning" : "good"),
      statTile("No quote selected", noSelection, "Has quotes but none marked selected", noSelection ? "warning" : "good"),
    ],
    columns: [{ label: "Requisition ref." }, { label: "Description" }, { label: "Supplier" }, { label: "Amount", cls: "num" },
      { label: "Quote date" }, { label: "Selected" }, { label: "Document" }],
    rows: () => rows,
    empty: "No quotes recorded.",
    cell: (r) => [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0]) || "—"}</span>`, `<span style="font-weight:600;">${esc(r[1])}</span>`,
      esc(r[2]), `<span class="mono">${fmtR(+r[3] || 0)}</span>`, `<span class="mono">${esc(r[4]) || "—"}</span>`,
      r[5] ? pill("Selected", "good") : pill("—", "neutral"), docChip("quote", r._id, "Quote document")],
    manage: () => listEditor(FIN_EDITORS.quotes()),
    afterRender: (h) => wireDocChips(h, rows, (r) => "Quote — " + (r[2] || r[1])),
  });
}

/* Contracts register — signed agreements with suppliers/professionals
   (item 3.4). Distinct from Suppliers, which tracks the entity, not the
   individual agreement's terms/expiry. */
const CONTRACT_STATUSES = ["Active", "Expiring Soon", "Expired", "Terminated"];
function renderFinContracts(host) {
  const rows = DATA.finProc.contracts || [];
  const now = new Date();
  const daysTo = (d) => (new Date(d) - now) / 86400000;
  const in60 = rows.filter((r) => r[5] && r[8] === "Active" && daysTo(r[5]) >= 0 && daysTo(r[5]) <= 60).length;
  const expiredButActive = rows.filter((r) => r[5] && r[8] === "Active" && daysTo(r[5]) < 0).length;
  mountRegister(host, {
    title: "Contracts Register", importKey: "fin_contracts",
    hint: "Signed agreements with suppliers, professionals and service providers — with the actual contract attached, so renewal and expiry never get missed.",
    stats: () => [
      statTile("Contracts on file", rows.length, "", ""),
      statTile("Active", rows.filter((r) => r[8] === "Active").length, "", "good"),
      statTile("Expiring within 60 days", in60, "", in60 ? "warning" : "good"),
      statTile("Expired but marked Active", expiredButActive, "Needs a status update", expiredButActive ? "critical" : "good"),
    ],
    columns: [{ label: "Ref." }, { label: "Party" }, { label: "Type" }, { label: "Start" }, { label: "End" },
      { label: "Value", cls: "num" }, { label: "Status" }, { label: "Document" }],
    rows: () => rows,
    empty: "No contracts recorded.",
    cell: (r) => {
      const late = r[5] && r[8] === "Active" && daysTo(r[5]) < 0;
      return [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0]) || "—"}</span>`, `<span style="font-weight:600;">${esc(r[1])}</span>`,
        esc(r[3]) || "—", `<span class="mono">${esc(r[4]) || "—"}</span>`,
        `<span class="mono" style="${late ? "color:var(--status-critical);font-weight:700;" : ""}">${esc(r[5]) || "—"}</span>`,
        `<span class="mono">${fmtR(+r[6] || 0)}</span>`, statusPill(r[8]), docChip("contract", r._id, "Signed contract")];
    },
    manage: () => listEditor(FIN_EDITORS.contracts()),
    afterRender: (h) => wireDocChips(h, rows, (r) => "Contract — " + r[1]),
  });
}

/* Goods/services received (GRN) — independent confirmation before payment
   (item 3.6): the classic segregation-of-duties control between the person
   who orders and the person who pays. */
const GRN_STATUSES = ["Received", "Partially Received", "Discrepancy", "Rejected"];
function renderFinGrn(host) {
  const rows = DATA.finProc.grn || [];
  const pos = DATA.finProc.pos || [];
  const grnPoRefs = new Set(rows.map((r) => r[1]).filter(Boolean));
  const needingGrn = pos.filter((p) => ["Delivered", "Invoiced", "Paid"].includes(p[6]));
  const missingGrn = needingGrn.filter((p) => !grnPoRefs.has(p[0])).length;
  const discrepancies = rows.filter((r) => r[7] === "Discrepancy").length;
  const withDoc = rows.filter((r) => docCount("grn", r._id) > 0).length;
  mountRegister(host, {
    title: "Goods/Services Received", importKey: "fin_grn",
    hint: "Independent confirmation that what was ordered actually arrived, before it's paid. Cross-checked against Purchase Orders below.",
    stats: () => [
      statTile("GRNs on file", rows.length, "", ""),
      statTile("POs delivered without a GRN", missingGrn, "Paid/invoiced with no receipt confirmed", missingGrn ? "critical" : "good"),
      statTile("Discrepancies", discrepancies, "Received didn't match ordered", discrepancies ? "warning" : "good"),
      statTile("Documents attached", `${withDoc} / ${rows.length}`, "", ""),
    ],
    columns: [{ label: "Ref." }, { label: "PO ref." }, { label: "Description" }, { label: "Received" }, { label: "Received by" },
      { label: "Condition" }, { label: "Status" }, { label: "Document" }],
    rows: () => rows,
    empty: "No goods/services receipts recorded.",
    cell: (r) => [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0]) || "—"}</span>`, `<span class="mono">${esc(r[1]) || "—"}</span>`,
      `<span style="font-weight:600;">${esc(r[2])}</span>`, `<span class="mono">${esc(r[3]) || "—"}</span>`, esc(r[4]) || "—",
      pill(r[5], r[5] === "Good" ? "good" : ["Poor", "Non-functional"].includes(r[5]) ? "critical" : "warning"),
      statusPill(r[7]), docChip("grn", r._id, "Delivery note / GRN")],
    manage: () => listEditor(FIN_EDITORS.grn()),
    afterRender: (h) => wireDocChips(h, rows, (r) => "GRN — " + r[2]),
  });
}

/* Annual Financial Statements — one row per financial year (item 4): draft →
   audited → adopted by members → filed with DALRRD/CIPC. Also read by the
   Institutional Score's "Annual financial statements / audit" criterion in
   preference to the old admin_records name-matching heuristic. */
const AFS_STATUSES = ["Draft", "Under Audit", "Audited", "Adopted", "Filed"];
function renderFinAfs(host) {
  const rows = [...(DATA.finProc.afs || [])].sort((a, b) => String(b[0]).localeCompare(String(a[0])));
  const latest = rows[0];
  const notFiled = rows.filter((r) => r[1] === "Adopted" && !r[4] && !r[5]).length;
  const withDoc = rows.filter((r) => docCount("afs", r._id) > 0).length;
  mountRegister(host, {
    title: "Annual Financial Statements", importKey: "fin_afs",
    hint: "One row per financial year — draft, under audit, adopted by members, then filed. Attach the actual AFS document; this feeds the Institutional Score directly.",
    stats: () => [
      statTile("Years on file", rows.length, "", ""),
      statTile("Latest year", latest ? latest[0] : "—", latest ? latest[1] : "", ""),
      statTile("Adopted but not yet filed", notFiled, "", notFiled ? "warning" : "good"),
      statTile("Documents attached", `${withDoc} / ${rows.length}`, "", ""),
    ],
    columns: [{ label: "Financial year" }, { label: "Status" }, { label: "Auditor" }, { label: "Approved by members" },
      { label: "Filed DALRRD" }, { label: "Filed CIPC" }, { label: "Document" }],
    rows: () => rows,
    empty: "No financial years recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, statusPill(r[1]), esc(r[2]) || "—",
      `<span class="mono">${esc(r[3]) || "—"}</span>`, `<span class="mono">${esc(r[4]) || "—"}</span>`, `<span class="mono">${esc(r[5]) || "—"}</span>`,
      docChip("afs", r._id, "AFS document")],
    manage: () => listEditor(FIN_EDITORS.afs()),
    afterRender: (h) => wireDocChips(h, rows, (r) => "Annual Financial Statements — " + r[0]),
  });
}

/* Members' remuneration — payments/benefits to EXCO/committee members
   (item 4.6), a known high-scrutiny area for CPAs. Links to the approving
   resolution by ref. rather than duplicating a document slot — the actual
   resolution document already lives in Governance → Resolutions. */
const MEMBER_PAY_TYPES = ["Sitting Allowance", "Stipend", "Travel/Subsistence", "Other Benefit"];
function renderFinMemberPay(host) {
  const rows = DATA.finProc.memberPay || [];
  const total = rows.reduce((s, r) => s + (+r[3] || 0), 0);
  const noResolution = rows.filter((r) => !(r[5] || "").trim()).length;
  const notDisclosed = rows.filter((r) => !r[6]).length;
  mountRegister(host, {
    title: "Members' Remuneration", importKey: "fin_member_pay",
    hint: "Payments and benefits to EXCO/committee members — a high-scrutiny area. Link each to the resolution that approved it and confirm it was disclosed at the AGM.",
    stats: () => [
      statTile("Total paid to members", fmtR(total), "All periods on file", ""),
      statTile("Payments", rows.length, "", ""),
      statTile("No resolution linked", noResolution, "Approval not referenced", noResolution ? "critical" : "good"),
      statTile("Not disclosed at AGM", notDisclosed, "", notDisclosed ? "warning" : "good"),
    ],
    columns: [{ label: "Member" }, { label: "Role" }, { label: "Type" }, { label: "Amount", cls: "num" },
      { label: "Period" }, { label: "Resolution ref." }, { label: "Disclosed AGM" }],
    rows: () => rows,
    empty: "No member payments recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, esc(r[1]) || "—", `<span class="pill neutral">${esc(r[2])}</span>`,
      `<span class="mono">${fmtR(+r[3] || 0)}</span>`, `<span class="mono">${esc(r[4]) || "—"}</span>`,
      (r[5] || "").trim() ? `<span class="mono">${esc(r[5])}</span>` : pill("Missing", "critical"),
      r[6] ? pill("Yes", "good") : pill("No", "warning")],
    manage: () => listEditor(FIN_EDITORS.memberPay()),
  });
}

/* Monthly bank reconciliations — a formal, signed-off statement (item 5.5),
   distinct from the per-transaction "reconciled" checkbox on Transactions. */
const BANKRECON_STATUSES = ["Draft", "Reviewed", "Signed Off"];
function bankReconDiff(r) { return (+r[1] || 0) - (+r[2] || 0); }
function renderFinBankRecon(host) {
  const rows = [...(DATA.finProc.bankRecon || [])].sort((a, b) => String(b[0]).localeCompare(String(a[0])));
  const unresolved = rows.filter((r) => Math.abs(bankReconDiff(r)) > 1).length;
  const notSignedOff = rows.filter((r) => r[5] !== "Signed Off").length;
  const missingDoc = rows.filter((r) => docCount("bankrecon", r._id) === 0).length;
  mountRegister(host, {
    title: "Bank Reconciliations", importKey: "fin_bank_recon",
    hint: "A formal, signed-off reconciliation for every month — attach the statement itself. This is the first thing an auditor asks for.",
    stats: () => [
      statTile("Months on file", rows.length, "", ""),
      statTile("Unresolved differences", unresolved, "Bank ≠ books by more than R1", unresolved ? "critical" : "good"),
      statTile("Not yet signed off", notSignedOff, "", notSignedOff ? "warning" : "good"),
      statTile("Missing the statement", missingDoc, "No file attached", missingDoc ? "warning" : "good"),
    ],
    columns: [{ label: "Period" }, { label: "Bank balance", cls: "num" }, { label: "Book balance", cls: "num" }, { label: "Difference", cls: "num" },
      { label: "Prepared by" }, { label: "Reviewed by" }, { label: "Status" }, { label: "Document" }],
    rows: () => rows,
    empty: "No bank reconciliations recorded.",
    cell: (r) => {
      const diff = bankReconDiff(r);
      return [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span class="mono">${fmtR(+r[1] || 0)}</span>`, `<span class="mono">${fmtR(+r[2] || 0)}</span>`,
        `<span class="mono" style="${Math.abs(diff) > 1 ? "color:var(--status-critical);font-weight:700;" : ""}">${fmtR(diff)}</span>`,
        esc(r[3]) || "—", esc(r[4]) || "—", statusPill(r[5]), docChip("bankrecon", r._id, "Reconciliation statement")];
    },
    manage: () => listEditor(FIN_EDITORS.bankRecon()),
    afterRender: (h) => wireDocChips(h, rows, (r) => "Bank Reconciliation — " + r[0]),
  });
}

/* Month-end close checklist (item 5.7/5.8) — ties journals, accruals, bank
   reconciliation and reporting together into one auditable per-month record. */
function closeCompletionPct(r) { const items = [r[1], r[2], r[3], r[4]]; return Math.round(items.filter(Boolean).length / items.length * 100); }
function renderFinClose(host) {
  const rows = [...(DATA.finProc.close || [])].sort((a, b) => String(b[0]).localeCompare(String(a[0])));
  const fullyClosed = rows.filter((r) => closeCompletionPct(r) === 100).length;
  const notSignedOff = rows.filter((r) => !(r[5] || "").trim()).length;
  const latest = rows[0];
  mountRegister(host, {
    title: "Month-End Close Checklist", importKey: "fin_close",
    hint: "Journals posted, accruals raised, bank reconciled, reports issued — one row per month, ticked off and signed.",
    stats: () => [
      statTile("Months tracked", rows.length, "", ""),
      statTile("Fully closed", fullyClosed, "All four steps done", ""),
      statTile("Latest month", latest ? `${closeCompletionPct(latest)}%` : "—", latest ? latest[0] : "", latest && closeCompletionPct(latest) < 100 ? "warning" : "good"),
      statTile("Not signed off", notSignedOff, "", notSignedOff ? "warning" : "good"),
    ],
    columns: [{ label: "Period" }, { label: "Journals" }, { label: "Accruals" }, { label: "Bank rec" }, { label: "Reports" },
      { label: "Complete", cls: "num" }, { label: "Signed off by" }, { label: "Sign-off date" }],
    rows: () => rows,
    empty: "No months tracked yet.",
    cell: (r) => {
      const pct = closeCompletionPct(r);
      const yn = (v) => (v ? pill("Done", "good") : pill("Pending", "warning"));
      return [`<span style="font-weight:600;">${esc(r[0])}</span>`, yn(r[1]), yn(r[2]), yn(r[3]), yn(r[4]),
        `<span class="mono" style="${pct === 100 ? "color:var(--status-good);" : "font-weight:700;"}">${pct}%</span>`,
        esc(r[5]) || "—", `<span class="mono">${esc(r[6]) || "—"}</span>`];
    },
    manage: () => listEditor(FIN_EDITORS.close()),
  });
}
const REQ_STATUSES = ["Submitted", "Approved", "Rejected", "Converted"];
function renderFinRequisitions(host) {
  const q = DATA.finProc.requisitions;
  const pending = q.filter((r) => r[7] === "Submitted").length;
  mountRegister(host, {
    title: "Purchase Requisitions", importKey: "proc_requisitions",
    hint: "Requests to spend — approved before a purchase order is raised.",
    stats: () => [
      statTile("Requisitions", q.length, "This cycle", ""),
      statTile("Awaiting approval", pending, "Submitted, not decided", pending ? "warning" : "good"),
      statTile("Approved / Converted", q.filter((r) => ["Approved", "Converted"].includes(r[7])).length, "Cleared to purchase", "good"),
      statTile("Value requested", fmtR(q.reduce((s, r) => s + (+r[4] || 0), 0)), "All requisitions", ""),
    ],
    columns: [{ label: "Ref." }, { label: "Date" }, { label: "Description" }, { label: "Category" }, { label: "Amount", cls: "num" }, { label: "Requested by" }, { label: "Approved by" }, { label: "Status" }],
    rows: () => q,
    empty: "No requisitions recorded.",
    cell: (r) => [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`, `<span class="mono">${esc(r[1])}</span>`,
      `<span style="font-weight:600;">${esc(r[2])}</span>`, esc(r[3]), `<span class="mono">${(+r[4] || 0).toLocaleString()}</span>`,
      esc(r[5]), esc(r[6]) || "—", statusPill(r[7])],
    manage: () => listEditor(FIN_EDITORS.requisitions()),
  });
}
const PO_STATUSES = ["Open", "Delivered", "Invoiced", "Paid", "Cancelled"];
function renderFinPOs(host) {
  const p = DATA.finProc.pos;
  const noReq = p.filter((r) => !r[5] && r[6] !== "Cancelled").length;
  mountRegister(host, {
    title: "Purchase Orders", importKey: "proc_purchase_orders",
    hint: "Commitments to suppliers. Each should trace back to an approved requisition.",
    stats: () => [
      statTile("Purchase orders", p.length, "This cycle", ""),
      statTile("Open / Delivered", p.filter((r) => ["Open", "Delivered", "Invoiced"].includes(r[6])).length, "Not yet paid", ""),
      statTile("Committed value", fmtR(p.reduce((s, r) => s + (+r[4] || 0), 0)), "All live POs", ""),
      statTile("No requisition", noReq, "Raised without a REQ", noReq ? "critical" : "good"),
    ],
    columns: [{ label: "Ref." }, { label: "Date" }, { label: "Supplier" }, { label: "Description" }, { label: "Amount", cls: "num" }, { label: "Requisition" }, { label: "Status" }],
    rows: () => p,
    empty: "No purchase orders recorded.",
    cell: (r) => [`<span class="mono" style="color:var(--ink-muted);">${esc(r[0])}</span>`, `<span class="mono">${esc(r[1])}</span>`,
      `<span style="font-weight:600;">${esc(r[2])}</span>`, esc(r[3]), `<span class="mono">${(+r[4] || 0).toLocaleString()}</span>`,
      r[5] ? `<span class="mono">${esc(r[5])}</span>` : `<span class="pill critical">none</span>`, statusPill(r[6])],
    manage: () => listEditor(FIN_EDITORS.pos()),
  });
}
const SUPP_STATUSES = ["Active", "Suspended", "Archived"];
const TAX_STATES = ["Valid", "Expired", "None"];
function renderFinSuppliers(host) {
  const s = DATA.finProc.suppliers;
  const noTax = s.filter((r) => r[4] !== "Valid" && r[6] === "Active").length;
  mountRegister(host, {
    title: "Supplier Register", importKey: "proc_suppliers",
    hint: "Vendors the CPA transacts with, and their tax-clearance / B-BBEE standing.",
    stats: () => [
      statTile("Suppliers", s.length, "On the register", ""),
      statTile("Active", s.filter((r) => r[6] === "Active").length, "Approved to transact", "good"),
      statTile("Tax clearance issue", noTax, "Active supplier, no valid TCC", noTax ? "critical" : "good"),
      statTile("Suspended", s.filter((r) => r[6] === "Suspended").length, "Blocked", s.filter((r) => r[6] === "Suspended").length ? "warning" : "good"),
    ],
    columns: [{ label: "Supplier" }, { label: "Category" }, { label: "Contact" }, { label: "Reg. no." }, { label: "Tax clearance" }, { label: "B-BBEE" }, { label: "Status" }],
    rows: () => s,
    empty: "No suppliers recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, esc(r[1]), `<span class="mono">${esc(r[2])}</span>`,
      `<span class="mono">${esc(r[3])}</span>`, statusPill(r[4] === "Valid" ? "Valid" : r[4] === "Expired" ? "Expired" : "Outstanding"),
      esc(r[5]), statusPill(r[6])],
    manage: () => listEditor(FIN_EDITORS.suppliers()),
  });
}
const PAY_STATUSES = ["Pending", "Paid", "Failed"];
function renderFinPayments(host) {
  const p = DATA.finProc.payments;
  const paid = p.filter((r) => r[7] === "Paid").reduce((s, r) => s + (+r[3] || 0), 0);
  mountRegister(host, {
    title: "Payments", importKey: "fin_payments",
    hint: "Money leaving the account — ideally each references a purchase order.",
    stats: () => [
      statTile("Payments", p.length, "This cycle", ""),
      statTile("Paid", fmtR(paid), p.filter((r) => r[7] === "Paid").length + " settled", "good"),
      statTile("Pending", p.filter((r) => r[7] === "Pending").length, "Awaiting release", p.filter((r) => r[7] === "Pending").length ? "warning" : "good"),
      statTile("Failed", p.filter((r) => r[7] === "Failed").length, "Need to re-issue", p.filter((r) => r[7] === "Failed").length ? "critical" : "good"),
    ],
    columns: [{ label: "Date" }, { label: "Payee" }, { label: "Description" }, { label: "Amount", cls: "num" }, { label: "Method" }, { label: "PO ref." }, { label: "Bank ref." }, { label: "Status" }],
    rows: () => p,
    empty: "No payments recorded.",
    cell: (r) => [`<span class="mono">${esc(r[0])}</span>`, `<span style="font-weight:600;">${esc(r[1])}</span>`, esc(r[2]),
      `<span class="mono">${(+r[3] || 0).toLocaleString()}</span>`, esc(r[4]),
      r[5] ? `<span class="mono">${esc(r[5])}</span>` : "—", `<span class="mono">${esc(r[6])}</span>`, statusPill(r[7])],
    manage: () => listEditor(FIN_EDITORS.payments()),
  });
}
function renderFinBVA(host) {
  const cats = DATA.finance.categories;
  const rows = cats.map(([name, budget]) => {
    const actual = categoryActual(name);
    return { name, budget: +budget || 0, actual, variance: (+budget || 0) - actual };
  });
  const tB = rows.reduce((s, r) => s + r.budget, 0);
  const tA = rows.reduce((s, r) => s + r.actual, 0);
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Total budget", fmtR(tB), "All categories", "")}
      ${statTile("Actual (ledger + entered)", fmtR(tA), fmtPct(tB ? tA / tB * 100 : 0) + " of budget", tA <= tB ? "good" : "critical")}
      ${statTile("Variance", fmtR(tB - tA), tB - tA >= 0 ? "under budget" : "over budget", tB - tA >= 0 ? "good" : "critical")}
      ${statTile("Over budget", rows.filter((r) => r.variance < 0).length, "Categories overspent", rows.filter((r) => r.variance < 0).length ? "warning" : "good")}
    </div>
    <div class="card-head" style="margin:18px 0 10px;"><div><h3 style="font-size:13px;">Budget vs Actual by category</h3>
      <span class="hint">Actual = matching expense transactions where captured, otherwise the entered figure.</span></div></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Category</th><th class="num">Budget</th><th class="num">Actual (YTD)</th><th class="num">Ledger</th><th class="num">Variance</th><th style="min-width:140px;">Used</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => {
        const pct = r.budget ? Math.round(r.actual / r.budget * 100) : 0;
        const tone = pct > 100 ? "critical" : pct < 40 ? "warning" : "good";
        return `<tr>
          <td style="font-weight:600;">${esc(r.name)}</td>
          <td class="num mono">${r.budget.toLocaleString()}</td>
          <td class="num mono">${r.actual.toLocaleString()}</td>
          <td class="num mono" style="color:var(--ink-muted);">${ledgerByCategory(r.name).toLocaleString()}</td>
          <td class="num mono" style="${r.variance < 0 ? "color:var(--status-critical);font-weight:700;" : ""}">${r.variance.toLocaleString()}</td>
          <td><div class="bar-track"><div class="bar-fill ${tone}" style="width:${Math.max(3, Math.min(100, pct))}%"></div></div>
            <span class="hint">${pct}%</span></td>
        </tr>`;
      }).join("") : emptyRow(6, "No budget categories — add them on the Budget tab.")}</tbody>
    </table></div>`;
}
function renderFinCompliance(host) {
  const s = DATA.finProc.suppliers, q = DATA.finProc.requisitions, p = DATA.finProc.pos, pay = DATA.finProc.payments;
  const pct = (n, d) => (d ? Math.round(n / d * 100) : 100);
  const checks = [
    ["Active suppliers with a valid tax clearance",
      s.filter((r) => r[6] === "Active" && r[4] === "Valid").length, s.filter((r) => r[6] === "Active").length],
    ["Purchase orders linked to a requisition",
      p.filter((r) => r[5]).length, p.filter((r) => r[6] !== "Cancelled").length],
    ["Requisitions with a recorded approver",
      q.filter((r) => r[6] || r[7] === "Rejected").length, q.length],
    ["Payments referencing a purchase order",
      pay.filter((r) => r[5]).length, pay.filter((r) => !/sars|paye|payroll|stipend/i.test(r[1] + r[2])).length],
    ["Transactions reconciled to the bank",
      (DATA.finProc.transactions || []).filter((r) => r[7]).length, (DATA.finProc.transactions || []).length],
  ];
  const overall = Math.round(checks.reduce((a, c) => a + pct(c[1], c[2]), 0) / checks.length);
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Procurement compliance", overall + "%", "Average across checks", overall >= 80 ? "good" : overall >= 50 ? "warning" : "critical")}
      ${statTile("Suppliers OK", pct(checks[0][1], checks[0][2]) + "%", "Valid tax clearance", "")}
      ${statTile("PO → requisition trace", pct(checks[1][1], checks[1][2]) + "%", "Authorised spend", "")}
      ${statTile("Payment → PO trace", pct(checks[3][1], checks[3][2]) + "%", "Excludes statutory", "")}
    </div>
    <div class="card-head" style="margin:18px 0 10px;"><div><h3 style="font-size:13px;">Procurement control checklist</h3>
      <span class="hint">Computed from the suppliers, requisitions, PO and payment registers.</span></div></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Control</th><th class="num">Met</th><th class="num">Of</th><th style="min-width:160px;">Compliance</th></tr></thead>
      <tbody>${checks.map((c) => {
        const v = pct(c[1], c[2]);
        const tone = v >= 80 ? "good" : v >= 50 ? "warning" : "critical";
        return `<tr><td>${esc(c[0])}</td><td class="num mono">${c[1]}</td><td class="num mono">${c[2]}</td>
          <td><div class="bar-track"><div class="bar-fill ${tone}" style="width:${Math.max(3, v)}%"></div></div>
          <span class="hint">${v}%</span></td></tr>`;
      }).join("")}</tbody>
    </table></div>`;
}

const PROJ_TABS = [
  { id: "pipeline", label: "Pipeline" },
  { id: "scorecards", label: "Scorecards" },
  { id: "cases", label: "Business Cases" },
  { id: "funding", label: "Funding Readiness" },
  { id: "markets", label: "Markets" },
  { id: "partnerships", label: "Partnerships" },
  { id: "revenue", label: "Revenue" },
  { id: "investment", label: "Investment Readiness" },
];
const PROJ_PANELS = {
  pipeline: renderProjPipeline, scorecards: renderProjScorecards, cases: renderProjCases, funding: renderProjFunding,
  markets: renderProjMarkets, partnerships: renderProjPartnerships, revenue: renderProjRevenue, investment: renderProjInvestment,
};
function renderProjects() {
  const strip = $("projects-subtabs");
  strip.innerHTML = subtabStrip("projects", PROJ_TABS);
  wireSubtabs(strip);
  const cur = SUBTAB.projects || "pipeline";
  (PROJ_PANELS[cur] || renderProjPipeline)($("projects-body"));
}
function renderProjPipeline(host) {
  const p = DATA.projects;
  const tB = p.reduce((s, r) => s + (+r[2] || 0), 0), tS = p.reduce((s, r) => s + (+r[3] || 0), 0);
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Projects", p.length, "In the pipeline", "")}
      ${statTile("Total budget", fmtR(tB), "", "")}
      ${statTile("Total spent", fmtR(tS), (tB ? fmtPct(tS / tB * 100) : "0%") + " of pipeline budget", "")}
      ${statTile("At risk", p.filter((r) => r[5] === "At Risk").length, "Needs Committee attention", p.filter((r) => r[5] === "At Risk").length ? "warning" : "good")}
    </div>
    <div id="projects-toolbar" style="display:flex;justify-content:flex-end;gap:6px;margin:16px 0 10px;">
      ${CAN_EDIT ? `<button class="btn" id="proj-import" type="button">Import CSV / Excel</button><button class="btn primary" id="proj-add" type="button">+ Add project</button>` : ""}
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Project</th><th>Stage</th><th class="num">Budget</th><th class="num">Spent</th><th style="min-width:130px;">Progress</th><th>Status</th>${CAN_EDIT ? "<th></th>" : ""}</tr></thead>
      <tbody>${p.length ? p.map((r, i) => `<tr>
        <td style="font-weight:600;">${esc(r[0])}</td>
        <td><span class="pill brand">${esc(r[1])}</span></td>
        <td class="num mono">${(+r[2] || 0).toLocaleString()}</td>
        <td class="num mono">${(+r[3] || 0).toLocaleString()}</td>
        <td><div class="progress"><span style="width:${Math.max(0, Math.min(100, +r[4] || 0))}%"></span></div></td>
        <td>${statusPill(r[5])}</td>
        ${CAN_EDIT ? `<td><div class="row-actions">
          <button type="button" data-e="${i}" title="Edit">${PENCIL}</button>
          <button type="button" data-d="${i}" title="Delete">${TRASH}</button></div></td>` : ""}
      </tr>`).join("") : emptyRow(CAN_EDIT ? 7 : 6, "No projects in the pipeline yet.")}</tbody>
    </table></div>`;
  const a = host.querySelector("#proj-add"); if (a) a.onclick = () => editProject(null);
  const im = host.querySelector("#proj-import"); if (im) im.onclick = () => importModal(IMPORT.projects);
  host.querySelectorAll("[data-e]").forEach((b) => (b.onclick = () => editProject(+b.dataset.e)));
  host.querySelectorAll("[data-d]").forEach((b) => (b.onclick = () => deleteProject(+b.dataset.d)));
}
function renderProjScorecards(host) {
  const p = DATA.projects;
  host.innerHTML = `
    <div class="card-head" style="margin:2px 0 12px;"><div><h3 style="font-size:13px;">Project Scorecards</h3>
      <span class="hint">Delivery, spend and readiness at a glance. Edit a project on the Pipeline tab.</span></div></div>
    <div class="grid grid-2">${p.length ? p.map((r) => {
      const pct = +r[4] || 0, spendPct = r[2] ? Math.round((+r[3] || 0) / r[2] * 100) : 0;
      const rdy = +r[9] || 0;
      const tone = r[5] === "At Risk" || r[5] === "Delayed" ? "critical" : r[5] === "On Track" || r[5] === "Complete" ? "good" : "warning";
      return `<div class="card">
        <div class="card-head"><h3>${esc(r[0])}</h3>${statusPill(r[5])}</div>
        <dl class="kv">
          <dt>Stage</dt><dd>${esc(r[1])}</dd>
          <dt>Budget</dt><dd>${fmtR(r[2])} · ${spendPct}% spent</dd>
          <dt>Expected impact</dt><dd>${esc(r[10] || "Medium")}</dd>
          <dt>Business case</dt><dd>${esc(r[6] || "None")}</dd>
          <dt>Funder</dt><dd>${esc(r[7]) || "—"}</dd>
        </dl>
        <div style="margin-top:8px;"><span class="hint">Delivery ${pct}%</span>
          <div class="bar-track"><div class="bar-fill ${tone}" style="width:${Math.max(3, pct)}%"></div></div></div>
        <div style="margin-top:6px;"><span class="hint">Funding readiness ${rdy}%</span>
          <div class="bar-track"><div class="bar-fill ${healthTone(rdy)}" style="width:${Math.max(3, rdy)}%"></div></div></div>
      </div>`;
    }).join("") : `<p class="muted">No projects yet.</p>`}</div>`;
}
function renderProjCases(host) {
  const p = DATA.projects;
  const done = p.filter((r) => ["Complete", "Approved", "Funded"].includes(r[6])).length;
  mountRegister(host, {
    title: "Business Cases", hint: "Business-case status per project — set it on the Pipeline tab. Attach documents on the Master File (Projects).",
    stats: () => [
      statTile("Projects", p.length, "In the pipeline", ""),
      statTile("Case complete+", done, "Complete / Approved / Funded", done ? "good" : "warning"),
      statTile("In drafting", p.filter((r) => ["Concept note", "Draft"].includes(r[6])).length, "Concept note / Draft", ""),
      statTile("No case", p.filter((r) => (r[6] || "None") === "None").length, "Not started", p.filter((r) => (r[6] || "None") === "None").length ? "critical" : "good"),
    ],
    columns: [{ label: "Project" }, { label: "Stage" }, { label: "Business case" }, { label: "Budget", cls: "num" }, { label: "Funder" }, { label: "Impact" }],
    rows: () => p,
    empty: "No projects yet.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, esc(r[1]), statusPill(r[6] || "None"),
      `<span class="mono">${(+r[2] || 0).toLocaleString()}</span>`, esc(r[7]) || "—", esc(r[10] || "Medium")],
    manage: () => listEditor({
      title: "Projects", arr: DATA.projects, section: "projects",
      rowLabel: (r) => `${r[0]} — ${r[6] || "None"}`,
      blank: () => ["", "Concept", 0, 0, 0, "Not Started", "None", "", 0, 0, "Medium"],
      fields: (r) => [
        { key: "name", label: "Project", type: "text", value: r[0], required: true },
        { key: "bc", label: "Business case", type: "select", options: BUSINESS_CASE_STATES, value: r[6] || "None" },
        { key: "funder", label: "Funder", type: "text", value: r[7] },
        { key: "cofund", label: "Co-funding secured (R)", type: "number", value: r[8], min: 0 },
        { key: "rdy", label: "Funding readiness %", type: "number", value: r[9], min: 0, max: 100 },
        { key: "impact", label: "Expected impact", type: "select", options: IMPACT_RATINGS, value: r[10] || "Medium" },
      ],
      write: (r, o) => { r[0] = o.name; r[6] = o.bc; r[7] = o.funder; r[8] = parseFloat(o.cofund) || 0; r[9] = parseFloat(o.rdy) || 0; r[10] = o.impact; },
    }),
  });
}
function renderProjFunding(host) {
  const p = DATA.projects;
  const rows = p.map((r) => {
    const checks = [
      ["Business case", ["Complete", "Approved", "Funded"].includes(r[6])],
      ["Budget defined", (+r[2] || 0) > 0],
      ["Funder engaged", !!r[7]],
      ["Co-funding secured", (+r[8] || 0) > 0],
      ["Readiness ≥ 60%", (+r[9] || 0) >= 60],
    ];
    const met = checks.filter((c) => c[1]).length;
    return { name: r[0], funder: r[7], readiness: +r[9] || 0, met, of: checks.length, checks };
  });
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.readiness, 0) / rows.length) : 0;
  const packUnlocked = stageUnlocked(7);
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Portfolio readiness", avg + "%", "Average across projects", avg >= 60 ? "good" : avg >= 35 ? "warning" : "critical")}
      ${statTile("Funder-linked", rows.filter((r) => r.funder).length + " / " + rows.length, "Have a named funder", "")}
      ${statTile("Fully ready", rows.filter((r) => r.met === r.of).length, "All checks met", rows.filter((r) => r.met === r.of).length ? "good" : "warning")}
      ${statTile("Co-funding", fmtR(p.reduce((s, r) => s + (+r[8] || 0), 0)), "Secured across the pipeline", "")}
    </div>
    <div class="card-head" style="margin:18px 0 10px;"><div><h3 style="font-size:13px;">Funding readiness by project</h3>
      <span class="hint">Computed from the project's business case, budget, funder and co-funding fields.</span></div>
      ${packUnlocked
        ? `<button class="btn primary" id="investor-pack-btn" type="button">Investor Readiness Pack (Word)</button>`
        : `<button class="btn" type="button" disabled title="Unlocks at Stage 7 — Scale, once GAD Foundation confirms this CPA has reached it.">🔒 Investor Readiness Pack</button>`}
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Project</th><th>Funder</th><th class="num">Checks met</th><th style="min-width:180px;">Readiness</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => {
        const v = Math.round(r.met / r.of * 100);
        return `<tr><td style="font-weight:600;">${esc(r.name)}</td><td>${esc(r.funder) || "—"}</td>
          <td class="num mono">${r.met} / ${r.of}</td>
          <td><div class="bar-track"><div class="bar-fill ${healthTone(v)}" style="width:${Math.max(3, v)}%"></div></div>
          <span class="hint">${r.checks.filter((c) => !c[1]).map((c) => c[0]).join(", ") || "all met"}</span></td></tr>`;
      }).join("") : emptyRow(4, "No projects yet.")}</tbody>
    </table></div>`;
  const ipb = host.querySelector("#investor-pack-btn");
  if (ipb) ipb.onclick = downloadInvestorPack;
}
/* Investor Readiness Pack — a curated, funder-facing summary. Gated to Stage 7
   (Scale) per the Journey's own definition of that stage ("a bankable business
   plan, investment-grade governance and finance, a funding pipeline"); the
   button in renderProjFunding() only renders when stageUnlocked(7). */
function downloadInvestorPack() {
  if (!stageUnlocked(7)) { toast("This unlocks at Stage 7 — Scale.", true); return; }
  const total = scoreTotal();
  const band = maturityBand(total);
  const exco = (DATA.committee || []).filter((r) => r[3] === "EXCO" || !r[3]);
  const bene = DATA.beneficiary || {};
  const revenue = (DATA.commercial?.revenue || []).filter((r) => r[4] === "Active");
  const recurring = revenue.reduce((s, r) => s + (+r[2] || 0), 0);
  const agreements = (DATA.commercial?.markets || []).filter((r) => ["MOU", "Signed offtake"].includes(r[5]));
  const pipeline = DATA.projects || [];
  const body = `
    <h2>Institutional Snapshot</h2>
    <table>
      <tr><td style="width:36%;font-weight:600;">CPA</td><td>${esc(DATA.cpa.name)}</td></tr>
      <tr><td style="font-weight:600;">Registration</td><td>${esc(DATA.cpa.reg || "—")}</td></tr>
      <tr><td style="font-weight:600;">Region</td><td>${esc(DATA.cpa.region || "—")}</td></tr>
      <tr><td style="font-weight:600;">Land extent</td><td>${esc(DATA.cpa.landExtent || "—")} ha across ${esc(DATA.cpa.portions || "—")} portion(s)</td></tr>
      <tr><td style="font-weight:600;">CPA360&trade; Institutional Score</td><td><b>${total} / 100</b> — ${esc(band.name)}</td></tr>
      <tr><td style="font-weight:600;">CPA360&trade; Journey stage</td><td>Stage 7 — Scale (GAD Foundation-confirmed)</td></tr>
    </table>
    <h2>Governance</h2>
    <table><tr><td style="width:36%;font-weight:600;">EXCO / office bearers</td><td>${exco.length} on record</td></tr>
      <tr><td style="font-weight:600;">Governance domain score</td><td>${domainScore(DATA.score.domains.find((d) => d.name === "Governance") || { achieved: 0 })} / 15</td></tr></table>
    <h2>Beneficiaries</h2>
    <table><tr><td style="width:36%;font-weight:600;">Verified beneficiaries</td><td>${bene.verified || 0} of ${bene.total || 0}</td></tr>
      <tr><td style="font-weight:600;">Households</td><td>${bene.households || 0}</td></tr></table>
    <h2>Finance</h2>
    <table><tr><td style="width:36%;font-weight:600;">Finance domain score</td><td>${domainScore(DATA.score.domains.find((d) => d.name === "Finance") || { achieved: 0 })} / 15</td></tr></table>
    <h2>Commercialisation &amp; Revenue</h2>
    <table>
      <tr><td style="width:36%;font-weight:600;">Active recurring revenue</td><td>${fmtR(recurring)} / year</td></tr>
      <tr><td style="font-weight:600;">Signed market agreements</td><td>${agreements.length}</td></tr>
    </table>
    <h2>Funding Pipeline</h2>
    <table>
      <tr><th>Project</th><th>Stage</th><th>Budget</th><th>Funder</th><th>Readiness</th></tr>
      ${pipeline.length ? pipeline.map((r) => `<tr><td>${esc(r[0])}</td><td>${esc(r[1] || "")}</td><td>${fmtR(r[2] || 0)}</td><td>${esc(r[7] || "—")}</td><td>${esc(r[9] || 0)}%</td></tr>`).join("")
        : `<tr><td colspan="5">No projects on record.</td></tr>`}
    </table>
    <p class="warn">This pack summarises institutional data recorded on CPA360&trade; as at ${new Date().toLocaleDateString("en-ZA", { day: "2-digit", month: "long", year: "numeric" })}.
      It is evidence of institutional readiness, not a guarantee of funding, financial return, or credit approval.</p>`;
  const html = permitDocShell("Investor Readiness Pack", DATA.cpa.name || "", body, "Prepared with CPA360™ from the association's own records. Evidence of institutional readiness only; not a guarantee of funding or returns.");
  downloadFile(`Investor-Readiness-Pack-${(DATA.cpa.name || "CPA").replace(/[^\w\- ]+/g, "_")}.doc`, html, "application/msword");
}
const MARKET_STATUSES = ["Exploring", "Negotiating", "Active", "Lapsed"];
const AGREEMENT_STATES = ["None", "Verbal", "MOU", "Signed offtake"];
function renderProjMarkets(host) {
  const m = DATA.commercial.markets;
  mountRegister(host, {
    title: "Markets", importKey: "markets",
    hint: "Buyers and channels for the CPA's produce, livestock and timber.",
    stats: () => [
      statTile("Market links", m.length, "On record", ""),
      statTile("Active", m.filter((r) => r[6] === "Active").length, "Selling now", "good"),
      statTile("With an agreement", m.filter((r) => ["MOU", "Signed offtake"].includes(r[5])).length, "MOU or signed offtake", ""),
      statTile("Exploring", m.filter((r) => r[6] === "Exploring").length, "Early stage", ""),
    ],
    columns: [{ label: "Commodity" }, { label: "Buyer" }, { label: "Channel" }, { label: "Volume" }, { label: "Price basis" }, { label: "Agreement" }, { label: "Status" }],
    rows: () => m,
    empty: "No market links recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, esc(r[1]), esc(r[2]), esc(r[3]), esc(r[4]),
      `<span class="pill ${["MOU", "Signed offtake"].includes(r[5]) ? "good" : "neutral"}">${esc(r[5])}</span>`, statusPill(r[6])],
    manage: () => listEditor(COM_EDITORS.markets()),
  });
}
const PARTNER_TYPES = ["Funder", "Technical", "Market", "Government", "NGO", "Other"];
const PARTNER_STATUSES = ["Prospective", "Active", "Concluded", "Lapsed"];
function renderProjPartnerships(host) {
  const pt = DATA.commercial.partnerships;
  mountRegister(host, {
    title: "Partnerships", importKey: "partnerships",
    hint: "Funders, technical partners, government and market relationships.",
    stats: () => [
      statTile("Partnerships", pt.length, "On record", ""),
      statTile("Active", pt.filter((r) => r[5] === "Active").length, "", "good"),
      statTile("Funders", pt.filter((r) => r[1] === "Funder" || r[1] === "Government").length, "Funding / government", ""),
      statTile("Prospective", pt.filter((r) => r[5] === "Prospective").length, "In discussion", ""),
    ],
    columns: [{ label: "Partner" }, { label: "Type" }, { label: "Purpose" }, { label: "Start" }, { label: "End" }, { label: "Status" }],
    rows: () => pt,
    empty: "No partnerships recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span class="pill neutral">${esc(r[1])}</span>`,
      `<span style="color:var(--ink-2);">${esc(r[2])}</span>`, `<span class="mono">${esc(r[3])}</span>`, `<span class="mono">${esc(r[4])}</span>`, statusPill(r[5])],
    manage: () => listEditor(COM_EDITORS.partnerships()),
  });
}
const REVENUE_SOURCES = ["Lease", "Enterprise sales", "Grant", "Services", "Other"];
function renderProjRevenue(host) {
  const rv = DATA.commercial.revenue;
  const recurring = rv.filter((r) => r[3] && r[4] === "Active").reduce((s, r) => s + (+r[2] || 0), 0);
  const bySource = REVENUE_SOURCES.map((s) => ({ s, n: rv.filter((r) => r[1] === s && r[4] === "Active").reduce((a, r) => a + (+r[2] || 0), 0) })).filter((x) => x.n > 0);
  mountRegister(host, {
    title: "Revenue Streams", importKey: "revenue_streams",
    hint: "How the CPA earns — leases, enterprise sales, grants and services.",
    stats: () => [
      statTile("Recurring revenue", fmtR(recurring), "Active & recurring, per year", "good"),
      statTile("Streams", rv.filter((r) => r[4] === "Active").length + " active", rv.length + " total on record", ""),
      statTile("Lease income", fmtR(rv.filter((r) => r[1] === "Lease" && r[4] === "Active").reduce((s, r) => s + (+r[2] || 0), 0)), "From land leases", ""),
      statTile("Own vs grant", recurring || bySource.length ? "diversified" : "grant-reliant", "Recurring non-grant revenue " + (recurring ? "in place" : "absent"), recurring ? "good" : "critical"),
    ],
    columns: [{ label: "Stream" }, { label: "Source" }, { label: "Annual amount", cls: "num" }, { label: "Recurring" }, { label: "Status" }],
    rows: () => rv,
    empty: "No revenue streams recorded.",
    cell: (r) => [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span class="pill neutral">${esc(r[1])}</span>`,
      `<span class="mono">${(+r[2] || 0).toLocaleString()}</span>`, r[3] ? "Yes" : "One-off", statusPill(r[4])],
    manage: () => listEditor(COM_EDITORS.revenue()),
  });
}
function renderProjInvestment(host) {
  const dom = DATA.score.domains.find((d) => d.name === "Investment readiness") || { achieved: 0, weight: 8 };
  const crits = critFor("Investment readiness");
  const p = DATA.projects;
  const rv = DATA.commercial.revenue;
  const ownRev = rv.filter((r) => r[1] !== "Grant" && r[4] === "Active").reduce((s, r) => s + (+r[2] || 0), 0);
  const signals = [
    ["Investment-readiness score", `${domainScore(dom)} / ${dom.weight}`, domainScore(dom) / dom.weight >= 0.6 ? "good" : "warning"],
    ["Own (non-grant) recurring revenue", fmtR(ownRev), ownRev > 0 ? "good" : "critical"],
    ["Projects with a complete business case", p.filter((r) => ["Complete", "Approved", "Funded"].includes(r[6])).length + " / " + p.length, ""],
    ["Signed market agreements", DATA.commercial.markets.filter((r) => r[5] === "Signed offtake").length, ""],
    ["Active partnerships", DATA.commercial.partnerships.filter((r) => r[5] === "Active").length, ""],
  ];
  host.innerHTML = `
    <div class="grid grid-4">${signals.slice(0, 4).map((s) => statTile(s[0], s[1], "", s[2])).join("")}</div>
    <div class="grid grid-2" style="margin-top:18px;">
      <div class="card"><div class="card-head"><h3>Investment-readiness rubric</h3>
        <button class="btn view-ok" data-goto="#/v/score" type="button">Open scorecard</button></div>
        ${crits.length ? `<ul class="crit-list">${crits.map((c) => {
          const cp = Math.round((+c.achieved || 0) / (c.weight || 1) * 100);
          return `<li><span class="crit-name">${esc(c.name)}</span>
            <span class="bar-track sm"><span class="bar-fill ${healthTone(cp)}" style="width:${Math.max(3, cp)}%"></span></span>
            <span class="mono crit-val">${(+c.achieved || 0)}/${c.weight}</span></li>`;
        }).join("")}</ul>` : `<p class="muted">Score this domain on Institutional Performance.</p>`}
      </div>
      <div class="card"><div class="card-head"><h3>Readiness signals</h3></div>
        <table><tbody>${signals.map((s) => `<tr><td>${esc(s[0])}</td>
          <td class="num mono" style="font-weight:600;">${esc(String(s[1]))}</td>
          <td>${s[2] ? pill(s[2] === "good" ? "OK" : s[2] === "critical" ? "Gap" : "Watch", s[2]) : ""}</td></tr>`).join("")}</tbody></table>
      </div>
    </div>`;
  host.querySelectorAll("[data-goto]").forEach((b) => (b.onclick = () => { location.hash = b.dataset.goto; }));
}

function renderImpact() {
  const i = DATA.impact;
  const hTotal = i.hectaresTotal || 1;
  const yr = new Date().getFullYear();
  /* "Dwelling on the Land" is aggregated live from the Household Records
     register's per-household "resident" flag, not a manually-typed figure —
     see the Households tab in the Beneficiary Centre. */
  const residentHH = DATA.beneficiaryCentre.households.filter((h) => h[13]).length;
  $("impact-stats").innerHTML = [
    statTile(`Jobs Created (FTE) — ${yr}`, i.jobsThisYear, i.jobsCumulative + " cumulative since Gate 2", "good"),
    statTile("Households Benefiting", i.householdsBenefit, fmtPct(i.householdsBenefit / (i.householdsTotal || 1) * 100) + " of represented households", ""),
    statTile("Households Dwelling on the Land", residentHH, fmtPct(residentHH / (i.householdsTotal || 1) * 100) + " of represented households live on the farm/in the community", ""),
    statTile("Enterprise Revenue", fmtR(i.revenue), "Annual, CPA-run enterprises", ""),
    statTile("Training Beneficiaries", i.training, "This year", ""),
  ].join("");
  $("impact-bars").innerHTML = i.jobsByYear.length ? barRows(
    i.jobsByYear.map(([y, v]) => ({ label: y, value: v, max: Math.max(1, ...i.jobsByYear.map((x) => x[1])) })),
    { fmtVal: (it) => it.value + " FTE" }
  ) : `<p class="muted">No yearly job figures recorded.</p>`;
  const pct = i.hectaresActive / hTotal * 100;
  $("impact-land-bar").style.width = Math.max(0, Math.min(100, pct)) + "%";
  $("impact-land-val").textContent = fmtPct(pct);
  $("impact-land-note").textContent =
    `${(+i.hectaresActive || 0).toLocaleString()} ha of the CPA's ${(+i.hectaresTotal || 0).toLocaleString()} ha land extent is under active agricultural, forestry or livestock production this year.`;
}

/* ============ Executive Dashboard ============ */
function domainByName(n) { return DATA.score.domains.find((d) => d.name === n) || { achieved: 0, weight: 1 }; }
function healthTone(pct) { return pct >= 75 ? "good" : pct >= 45 ? "warning" : "critical"; }

const PRIORITY = (days, status) => status === "Overdue" || days < 0 ? "high" : days <= 14 ? "high" : days <= 45 ? "medium" : "low";
function renderExec() {
  const total = scoreTotal();
  const band = maturityBand(total);
  const bandRow = (DATA.score.bands || []).find((b) => b[0] === band.name) || [band.name, "", ""];
  const stage = DATA.gates.find((g) => g.state === "current") || DATA.gates[0] || { n: 1, name: "Assess" };
  const jb = JOURNEY.find((s) => s.n === stage.n) || JOURNEY[0];
  const now = new Date();
  const alerts = computeAlerts();

  const ns = nextStep();
  $("exec-next").innerHTML = `
    <div class="en-txt"><div class="en-eyebrow">What must happen next</div><div class="en-line">${esc(ns.line)}</div></div>
    <button class="btn primary view-ok" data-goto="${ns.goto}" type="button">${esc(ns.label)}</button>`;

  const closed = DATA.actions.filter((a) => a[5] === "Completed").length;
  const openN = DATA.actions.length - closed;
  const evidence = Object.values((DATA._docCounts || {}).action || {}).reduce((s, n) => s + n, 0);
  const domTone = alerts.some((a) => a.tone === "critical") ? "critical" : alerts.length ? "warning" : "good";

  $("exec-top").innerHTML = `
    <div class="ex-score">
      <div class="es-lbl">CPA360 Institutional Score</div>
      ${scoreGauge(total, 100, 148)}
      <div class="pill brand es-band">${esc(band.name)} band</div>
      <div class="es-desc">${esc(bandRow[2] || "")}</div>
      <button class="btn view-ok" data-goto="#/v/score" type="button">View performance</button>
    </div>
    <div class="ex-cards">
      <div class="ex-card">
        <div class="k">Journey stage</div>
        <div class="v">${stage.n}<span> / 7</span></div>
        <div class="s">${esc(jb.key)}</div>
        <a class="mini view-ok" data-goto="#/v/journey">Open the Journey</a>
      </div>
      <div class="ex-card">
        <div class="k">This cycle</div>
        <div class="v">${closed}<span> closed</span></div>
        <div class="s">${openN} action${openN === 1 ? "" : "s"} still open · ${evidence} evidence file${evidence === 1 ? "" : "s"}</div>
      </div>
      <div class="ex-card">
        <div class="k">Needs attention</div>
        <div class="v">${alerts.length}</div>
        <div class="s ${domTone === "good" ? "good" : domTone}">${alerts.length ? esc(alerts[0].text) : "Nothing outstanding"}</div>
      </div>
    </div>`;

  // priority actions — the centrepiece
  const pri = DATA.actions
    .filter((a) => a[5] !== "Completed")
    .map((a) => ({ a, days: a[4] ? (new Date(a[4]) - now) / 86400000 : 9e9 }))
    .sort((x, y) => x.days - y.days)
    .slice(0, 8);
  $("exec-actions").innerHTML = pri.length ? pri.map(({ a, days }) => {
    const over = a[5] === "Overdue" || (a[4] && days < 0);
    const p = PRIORITY(days, a[5]);
    return `<tr>
      <td data-label="Action" style="min-width:200px;font-weight:600;">${esc(a[2])}</td>
      <td data-label="Owner">${esc(a[3]) || "—"}</td>
      <td data-label="Due" class="mono ${over ? "pa-over" : ""}" style="white-space:nowrap;">${esc(a[4] || "—")}</td>
      <td data-label="Priority"><span class="pa-pri ${p}">${p}</span></td>
      <td data-label="Status">${statusPill(a[5])}</td>
    </tr>`;
  }).join("") : emptyRow(5, "No open actions — every item is closed.");

  // performance by domain
  $("exec-domains").innerHTML = DATA.score.domains.map((d) => {
    const sc = domainScore(d), pct = Math.round((sc / (d.weight || 1)) * 100);
    return `<div class="dom-row">
      <span class="dr-name">${esc(d.name)}</span>
      <span class="bar-track"><span class="bar-fill ${healthTone(pct)}" style="width:${Math.max(3, pct)}%"></span></span>
      <span class="dr-val">${sc}/${d.weight}</span>
    </div>`;
  }).join("");

  // what needs attention
  $("exec-attention").innerHTML = alerts.length
    ? alerts.slice(0, 7).map((x) => `<li>${pill(x.tone === "critical" ? "Risk" : x.tone === "warning" ? "Watch" : "Note", x.tone === "info" ? "neutral" : x.tone)}
        <span class="ea-desc">${esc(x.text)}</span>
        <button class="btn view-ok" data-goto="${x.goto}" type="button" style="padding:3px 9px;font-size:10.5px;">Open</button></li>`).join("")
    : `<li class="muted">Nothing needs attention right now.</li>`;

  // upcoming deadlines — merge action due-dates + governance calendar
  const dl = [
    ...DATA.actions.filter((a) => a[5] !== "Completed" && a[4] && new Date(a[4]) >= now)
      .map((a) => ({ date: a[4], label: a[2], who: a[3] || a[1] || "Action" })),
    ...(DATA.governance?.calendar || []).filter((r) => r[2] && new Date(r[2]) >= now && r[5] !== "Done")
      .map((r) => ({ date: r[2], label: r[0], who: r[1] })),
  ].sort((x, y) => new Date(x.date) - new Date(y.date)).slice(0, 6);
  $("exec-deadlines").innerHTML = dl.length ? dl.map((d) => `
    <li><span class="mono ea-due">${esc(d.date)}</span><span class="ea-desc">${esc(d.label)}</span>
      <span class="ea-cat">${esc(d.who)}</span></li>`).join("")
    : `<li class="muted">No upcoming deadlines recorded.</li>`;

  // financial alerts
  const f = DATA.finance;
  const fa = [];
  if (f.ytdExpActual > f.ytdExpBudget) fa.push(["critical", `Expenditure is over YTD budget by ${fmtR(f.ytdExpActual - f.ytdExpBudget)}.`]);
  if (f.ytdIncomeActual < f.ytdIncomeBudget * 0.9) fa.push(["warning", `Income is ${fmtPct((1 - f.ytdIncomeActual / (f.ytdIncomeBudget || 1)) * 100)} below the YTD income budget.`]);
  const runway = f.ytdExpActual ? f.cashBalance / (f.ytdExpActual / 9) : null;  // rough months
  if (runway != null && runway < 3) fa.push(["critical", `Cash runway is about ${runway.toFixed(1)} months at the current burn rate.`]);
  (f.categories || []).forEach(([n, b, ac]) => { if (b && ac / b > 1.1) fa.push(["warning", `"${n}" is ${fmtPct((ac / b - 1) * 100)} over its annual budget.`]); });
  $("exec-finance").innerHTML = fa.length ? fa.slice(0, 5).map(([tone, m]) =>
    `<li>${pill(tone === "critical" ? "Alert" : "Watch", tone)}<span class="ea-desc">${esc(m)}</span></li>`).join("")
    : `<li class="muted">No financial alerts — budget and cash within tolerance.</li>`;

  // project status
  const p = DATA.projects;
  $("exec-projects").innerHTML = p.length ? p.slice(0, 6).map(([name, stg, budget, spent, pct, status]) => `
    <li><span class="ea-desc">${esc(name)}</span>
      <span class="pill brand">${esc(stg)}</span>
      <span style="min-width:90px;"><div class="progress"><span style="width:${Math.max(0, Math.min(100, +pct || 0))}%"></span></div></span>
      <span>${statusPill(status)}</span></li>`).join("")
    : `<li class="muted">No projects in the pipeline.</li>`;

  // recent documents
  renderExecDocs();
  renderExecExtras();
}

/* Optional dashboard widgets (hidden until someone adds them via Customize dashboard). */
function renderExecExtras() {
  const reg = (DATA.beneficiaryCentre && DATA.beneficiaryCentre.register) || [];
  const bene = $("exec-bene");
  if (bene) {
    const active = reg.filter((r) => r[8] === "Active"), ver = active.filter((r) => r[9] === "Verified").length;
    const pct = active.length ? Math.round((ver / active.length) * 100) : 0, noId = active.filter((r) => !memberHasId(r)).length;
    bene.innerHTML = `<div class="bs-top"><div><div class="bs-n">${active.length.toLocaleString("en-ZA")}</div><div class="hint">active members</div></div>
      <div style="flex:1;min-width:140px;"><div class="hint" style="display:flex;justify-content:space-between;"><span>Verified</span><b>${pct}%</b></div>
        <div class="progress"><span style="width:${pct}%"></span></div></div></div>
      <div class="bs-row"><span>Awaiting verification</span><b>${(active.length - ver).toLocaleString("en-ZA")}</b></div>
      <div class="bs-row"><span>No ID copy on file</span><b>${noId.toLocaleString("en-ZA")}</b></div>
      <div class="bs-row"><span>No birth date</span><b>${active.filter((r) => !parseIso(r[3])).length.toLocaleString("en-ZA")}</b></div>
      <div class="bs-row"><span>Households</span><b>${((DATA.beneficiaryCentre && DATA.beneficiaryCentre.households) || []).length.toLocaleString("en-ZA")}</b></div>`;
  }
  const bd = $("exec-bdays");
  if (bd) {
    const today = new Date();
    const list = reg.filter((r) => r[8] === "Active").map((r) => ({ r, i: birthInfo(r, today) })).filter((x) => x.i && x.i.days <= 7).sort((a, b) => a.i.days - b.i.days || natCmp(a.r[1], b.r[1])).slice(0, 8);
    bd.innerHTML = list.length ? list.map(({ r, i }) => `<li><span class="ea-desc"><b>${esc(r[1])}</b></span><span class="ea-cat">turns ${i.turns}</span><span class="mono ea-due">${i.days === 0 ? "today" : i.days === 1 ? "tomorrow" : "in " + i.days + " days"}</span></li>`).join("")
      : `<li class="muted">No birthdays in the next 7 days.</li>`;
  }
  const ql = $("exec-quick");
  if (ql) {
    const links = [["Add a beneficiary", "#/v/beneficiary/register"], ["Add from an ID copy", "#/v/beneficiary/register"], ["Compose a message", "#/v/communication"], ["Family trees", "#/v/beneficiary/trees"], ["Households", "#/v/beneficiary/households"],
      ["Action tracker", "#/v/actions"], ["Governance", "#/v/profile"], ["Finance", "#/v/finance"], ["Master File", "#/v/masterfile"]];
    ql.innerHTML = links.map(([l, h]) => `<button type="button" class="ql view-ok" data-goto="${h}">${esc(l)}</button>`).join("");
  }
}
let EXEC_LAYOUT = null;
function ensureDashLayout() {
  const grid = $("exec-grid");
  if (!grid) return;
  if (grid._dl) { grid._dl.refresh(); return; }
  grid._dl = initDashLayout({
    grid, bar: $("dash-bar"), isAdmin: ROLE === "admin" || ROLE === "owner", toast, cacheKey: `cpa360.dash.${orgId}.exec`,
    load: () => repo.getDashLayouts(orgId, "exec"), save: (l) => repo.saveDashLayout(orgId, l), saveDefault: (l) => repo.saveDashLayout(orgId, l, { asDefault: true }),
    clearOwn: () => repo.saveDashLayout(orgId, null), clearDefault: () => repo.saveDashLayout(orgId, null, { asDefault: true }),
  });
  EXEC_LAYOUT = grid._dl;
}

async function renderExecDocs() {
  const el = $("exec-docs");
  if (!el) return;
  try {
    const { data } = await repo.recentDocs(orgId, 6);
    el.innerHTML = (data && data.length) ? data.map((d) => `
      <li><span class="ea-cat">${esc(d.section)}</span>
        <span class="ea-desc">${esc(d.name)}</span>
        <span class="mono ea-due">${esc((d.uploaded_at || "").slice(0, 10))}</span></li>`).join("")
      : `<li class="muted">No documents uploaded yet.</li>`;
  } catch (e) { el.innerHTML = `<li class="muted">Couldn't load documents.</li>`; }
}

/* ============ CPA360 Journey — stage readiness & gating ============
   Advancing a stage used to be a free-text dropdown any member could set —
   fine while the stage was purely descriptive, unsafe once it also unlocks
   features (a CPA could just declare itself "Stage 7"). Now the client only
   ever *proposes*: it evaluates STAGE_READY[nextStage] against the CPA's own
   live data and, when met, calls flag_stage_review() (server-side, checked
   against the CPA's actual current gate — see migration 0037). Only a GAD
   Foundation reviewer approving that flag (decide_stage_review(), the
   Stage Reviews screen) moves `gates`/`orgs.current_gate`. */
function pctDomain(name) {
  const d = DATA.score.domains.find((x) => x.name === name);
  if (!d || !d.weight) return 0;
  return domainScore(d) / d.weight;
}
const STAGE_READY = {
  2: () => {
    const identity = !!(DATA.cpa.name && DATA.cpa.reg);
    const bene = (DATA.beneficiaryCentre?.register || []).length;
    const scored = scoreTotal() > 0;
    return { ready: identity && bene > 0 && scored,
      detail: `Institutional identity captured: ${identity ? "yes" : "no"}; beneficiary records on file: ${bene}; baseline score computed: ${scored ? "yes" : "no"}.` };
  },
  3: () => {
    const gov = pctDomain("Governance"), comp = pctDomain("Compliance");
    const bank = (DATA.finProc?.bankRecon || []).length > 0;
    return { ready: gov >= 0.6 && comp >= 0.5 && bank,
      detail: `Governance ${Math.round(gov * 100)}% (need 60%); Compliance ${Math.round(comp * 100)}% (need 50%); bank reconciliation on record: ${bank ? "yes" : "no"}.` };
  },
  4: () => {
    const admin = pctDomain("Administration"), fin = pctDomain("Finance");
    const overdue = (DATA.actions || []).filter((a) => a[5] === "Overdue").length;
    return { ready: admin >= 0.65 && fin >= 0.65 && overdue <= 2,
      detail: `Administration ${Math.round(admin * 100)}% (need 65%); Finance ${Math.round(fin * 100)}% (need 65%); overdue actions: ${overdue} (need ≤ 2).` };
  },
  5: () => {
    const admin = pctDomain("Administration");
    const afsOk = (DATA.finProc?.afs || []).some((r) => ["Audited", "Adopted", "Filed"].includes(r[1]));
    const total = scoreTotal();
    return { ready: admin >= 0.8 && afsOk && total >= 71,
      detail: `Administration ${Math.round(admin * 100)}% (need 80%); an adopted/audited/filed AFS on record: ${afsOk ? "yes" : "no"}; total score ${total} (need ≥ 71).` };
  },
  6: () => {
    const prod = pctDomain("Productivity");
    return { ready: prod >= 0.6, detail: `Productivity ${Math.round(prod * 100)}% (need 60%).` };
  },
  7: () => {
    const comm = pctDomain("Commercialisation"), inv = pctDomain("Investment readiness");
    return { ready: comm >= 0.6 && inv >= 0.5,
      detail: `Commercialisation ${Math.round(comm * 100)}% (need 60%); Investment readiness ${Math.round(inv * 100)}% (need 50%).` };
  },
};
function currentStageN() { return (DATA.gates.find((g) => g.state === "current") || DATA.gates[0] || { n: 1 }).n; }
function stageUnlocked(n) { return currentStageN() >= n; }
function pendingStageReview() { return (DATA.stageReviews || []).find((r) => r.status === "pending"); }
async function maybeFlagStageReadiness() {
  if (!DATA || !DATA.gates.length) return;
  const cur = currentStageN();
  if (cur >= 7) return;
  const toStage = cur + 1;
  const rule = STAGE_READY[toStage];
  if (!rule) return;
  const { ready, detail } = rule();
  if (!ready) return;
  if ((DATA.stageReviews || []).some((r) => r.to_stage === toStage && r.status === "pending")) return;
  await repo.flagStageReview(orgId, toStage, { detail, at: new Date().toISOString() });
}
function renderJourney() {
  const curN = currentStageN();
  $("journey-list").innerHTML = JOURNEY.map((s) => {
    const g = DATA.gates.find((x) => x.n === s.n) || { state: "upcoming", name: s.key };
    const cls = g.state === "done" ? "done" : g.state === "current" ? "current" : "";
    return `<div class="journey-step ${cls}">
      <div class="js-rail"><div class="js-dot">${g.state === "done" ? "✓" : s.n}</div></div>
      <div class="js-body">
        <div class="js-head"><h3>${esc((g.name || s.key).toUpperCase())}</h3>
          ${g.state === "current" ? '<span class="pill brand">Current stage</span>' : g.state === "done" ? '<span class="pill good">Complete</span>' : ""}</div>
        <p>${esc(s.blurb)}</p>
      </div>
    </div>`;
  }).join("");
  const cur = JOURNEY.find((s) => s.n === curN) || JOURNEY[0];
  const pending = pendingStageReview();
  const lastHeld = !pending && [...(DATA.stageReviews || [])].reverse().find((r) => r.status === "held");
  $("journey-note").innerHTML =
    `This CPA is at <strong>Stage ${curN} — ${esc(cur.key)}</strong>, confirmed by GAD Foundation. ` +
    (curN < 7 ? `Next: <strong>${esc(JOURNEY[curN].key)}</strong>.` : `The final stage — focus on sustaining investment readiness.`) +
    (pending ? `<br><span class="pill brand" style="margin-top:6px;display:inline-block;">Flagged for review — Stage ${pending.to_stage} (${esc(JOURNEY.find((s) => s.n === pending.to_stage)?.key || "")})</span> A GAD Foundation reviewer will confirm before anything unlocks.` :
     lastHeld ? `<br><span class="pill" style="margin-top:6px;display:inline-block;">Last review (Stage ${lastHeld.to_stage}) was held${lastHeld.decision_note ? ": " + esc(lastHeld.decision_note) : ""}.</span>` : "");
}
function checkStageReadiness() {
  const cur = currentStageN();
  if (cur >= 7) {
    openModal("Stage readiness", [{ key: "i", label: "Status", type: "info", value: "This CPA is already at the final stage (Scale)." }], () => {}, "OK");
    return;
  }
  const toStage = cur + 1;
  const next = JOURNEY.find((s) => s.n === toStage);
  const pending = pendingStageReview();
  const { ready, detail } = STAGE_READY[toStage] ? STAGE_READY[toStage]() : { ready: false, detail: "No readiness rule defined." };
  const fields = [
    { key: "i1", label: `Readiness for Stage ${toStage} — ${next.key}`, type: "info", value: detail },
  ];
  if (pending) {
    fields.push({ key: "i2", label: "Status", type: "info", value: `Already flagged for GAD Foundation review on ${new Date(pending.flagged_at).toLocaleDateString("en-ZA")}.` });
  } else if (ready && CAN_EDIT) {
    fields.push({ key: "i2", label: "Status", type: "info", value: "Criteria met — flagging this CPA for GAD Foundation review now." });
  } else if (ready) {
    fields.push({ key: "i2", label: "Status", type: "info", value: "Criteria met — ask an editor on this CPA to flag it for GAD Foundation review." });
  } else {
    fields.push({ key: "i2", label: "Status", type: "info", value: "Not yet ready — keep building the registers above and this will flag automatically." });
  }
  openModal(`Check readiness — Stage ${toStage}`, fields, () => {
    if (ready && !pending && CAN_EDIT) {
      maybeFlagStageReadiness()
        .then(() => {
          DATA.stageReviews = DATA.stageReviews || [];
          DATA.stageReviews.push({ from_stage: cur, to_stage: toStage, status: "pending", flagged_detail: { detail }, flagged_at: new Date().toISOString() });
          toast(`Flagged for GAD Foundation review — Stage ${toStage}.`);
          renderCurrent();
        })
        .catch((e) => toast("Couldn't flag for review: " + (e?.message || e), true));
    }
  }, "OK");
}

/* ============ Institutional Performance — auto-scored criteria ============
   Each of the 40 default criteria has a rule here that reads the CPA's own
   register data and returns { ratio (0-1), detail (human-readable rationale) }.
   syncAutoScore() applies these to DATA.score.criteria (skipping any a CPA
   has deliberately locked to a manual value — see editDomain()), rolls the
   result up into each "detailed" domain's total, and reports whether
   anything changed so the caller knows whether to persist it. This is what
   makes the 100-point score a live reflection of the registers, not a
   hand-typed number: add a document, verify a household, close a dispute —
   the relevant criterion re-scans on the next commit(). */
const AUTO_SCORE_RULES = {
  Governance: {
    "Constitution & registration current": (D) => {
      const mf = (D.masterFile || []).find((r) => /governance/i.test(r[1] || ""));
      const pct = mf ? (+mf[3] || 0) : 0;
      return { ratio: pct / 100, detail: mf ? `Master File "${mf[1]}" completeness ${pct}%` : "No 'Governance' Master File category found" };
    },
    "EXCO properly constituted & functional": (D) => {
      const n = (D.committee || []).length;
      return { ratio: Math.min(1, n / 5), detail: `${n} EXCO/office-bearer record(s) on file (target 5+)` };
    },
    "Regular minuted committee meetings": (D) => {
      const now = Date.now(), win = 365 * 86400000;
      const recent = (D.governance.meetings || []).filter((r) => r[1] && (now - new Date(r[1]).getTime()) <= win);
      if (!recent.length) return { ratio: 0, detail: "No meetings recorded in the last 12 months" };
      const adopted = recent.filter((r) => r[5] === "Adopted").length;
      return { ratio: adopted / recent.length, detail: `${adopted}/${recent.length} meeting(s) in the last 12 months have adopted minutes` };
    },
    "AGM held annually with quorum": (D) => {
      const agms = (D.governance.meetings || []).filter((r) => r[0] === "AGM" || r[0] === "SGM")
        .sort((a, b) => String(b[1]).localeCompare(String(a[1])));
      if (!agms.length) return { ratio: 0, detail: "No AGM/SGM recorded" };
      const last = agms[0];
      const days = (Date.now() - new Date(last[1]).getTime()) / 86400000;
      if (days > 400) return { ratio: 0, detail: `Last AGM/SGM was ${Math.round(days)} days ago (${last[1]})` };
      return { ratio: last[3] === "Quorate" ? 1 : 0.5, detail: `Last AGM/SGM ${last[1]} — quorum: ${last[3] || "not recorded"}` };
    },
    "Conflict-of-interest register maintained": (D) => {
      const coi = D.governance.coi || [];
      if (!coi.length) return { ratio: 0.5, detail: "No declarations on record yet (baseline credit)" };
      const resolved = coi.filter((r) => !["Outstanding", "Declared"].includes(r[5])).length;
      return { ratio: resolved / coi.length, detail: `${resolved}/${coi.length} declaration(s) managed, recused or closed` };
    },
  },
  Beneficiaries: {
    "Master beneficiary register complete": (D) => {
      // Weighted blend, not an all-or-nothing AND: real recovered paper registers
      // often have IDs for most members but never captured DOB at all — that
      // shouldn't zero out a register that's otherwise substantially complete.
      const reg = D.beneficiaryCentre.register || [];
      if (!reg.length) return { ratio: 0, detail: "Register is empty" };
      const withId = reg.filter((r) => (r[4] || "").trim()).length;
      const withDob = reg.filter((r) => (r[3] || "").trim()).length;
      const ratio = 0.7 * (withId / reg.length) + 0.3 * (withDob / reg.length);
      return { ratio, detail: `${withId}/${reg.length} member(s) have an ID on file, ${withDob}/${reg.length} have a date of birth` };
    },
    "Verification process operating": (D) => {
      const reg = D.beneficiaryCentre.register || [];
      if (!reg.length) return { ratio: 0, detail: "Register is empty" };
      const v = reg.filter((r) => r[9] === "Verified").length;
      return { ratio: v / reg.length, detail: `${v}/${reg.length} member(s) verified` };
    },
    "Household records maintained": (D) => {
      const hh = D.beneficiaryCentre.households || [];
      if (!hh.length) return { ratio: 0, detail: "No households recorded" };
      const v = hh.filter((r) => r[17] === "Verified").length;
      return { ratio: v / hh.length, detail: `${v}/${hh.length} household(s) verified` };
    },
    "Succession & deceased updates current": (D) => {
      const reg = D.beneficiaryCentre.register || [];
      const dead = reg.filter((r) => r[8] === "Deceased");
      if (!dead.length) return { ratio: 1, detail: "No deceased members on the register" };
      const succ = D.beneficiaryCentre.succession || [];
      const withCase = dead.filter((r) => succ.some((s) => s[0] === r[0])).length;
      return { ratio: withCase / dead.length, detail: `${withCase}/${dead.length} deceased member(s) have a succession case lodged` };
    },
    "Dispute / duplicate resolution active": (D) => {
      const d = D.beneficiaryCentre.disputes || [];
      if (!d.length) return { ratio: 1, detail: "No open disputes" };
      const resolved = d.filter((r) => r[5] === "Resolved").length;
      return { ratio: resolved / d.length, detail: `${resolved}/${d.length} dispute case(s) resolved` };
    },
  },
  Administration: {
    "Master file complete & indexed": (D) => {
      const mf = D.masterFile || [];
      if (!mf.length) return { ratio: 0, detail: "Master File index is empty" };
      const avg = mf.reduce((s, r) => s + (+r[3] || 0), 0) / mf.length;
      return { ratio: avg / 100, detail: `Master File average completeness ${Math.round(avg)}%` };
    },
    "Records management system in use": (D) => {
      const n = (D.admin.records || []).length;
      return { ratio: Math.min(1, n / 5), detail: `${n} record series tracked (target 5+)` };
    },
    "Correspondence & resolution tracking": (D) => {
      const c = D.admin.correspondence || [];
      if (!c.length) return { ratio: 0, detail: "No correspondence recorded" };
      const now = Date.now();
      const overdue = c.filter((r) => r[6] && new Date(r[6]).getTime() < now && r[8] !== "Closed").length;
      return { ratio: 1 - overdue / c.length, detail: `${c.length - overdue}/${c.length} correspondence item(s) not overdue` };
    },
    "Delegation of authority matrix in place": (D) => {
      const n = (D.admin.doa || []).length;
      return { ratio: Math.min(1, n / 5), detail: `${n} delegation line(s) recorded (target 5+)` };
    },
  },
  Finance: {
    "Approved annual budget": (D) => {
      const b = +D.finance.annualBudget || 0;
      return { ratio: b > 0 ? 1 : 0, detail: b > 0 ? `Annual budget of R${Math.round(b).toLocaleString()} set` : "No annual budget set" };
    },
    "Bookkeeping current & reconciled": (D) => {
      const t = D.finProc.transactions || [];
      if (!t.length) return { ratio: 0, detail: "No transactions recorded" };
      const r = t.filter((x) => x[7]).length;
      return { ratio: r / t.length, detail: `${r}/${t.length} transaction(s) reconciled to the bank` };
    },
    "Annual financial statements / audit": (D) => {
      // Prefer the dedicated AFS register (Finance → Annual Financial Statements)
      // once it has data — a graduated read of real lifecycle progress, not just
      // a yes/no guess from a Master File record-series name.
      const afs = D.finProc.afs || [];
      if (afs.length) {
        const latest = [...afs].sort((a, b) => String(b[0]).localeCompare(String(a[0])))[0];
        const byStatus = { "Draft": 0.2, "Under Audit": 0.4, "Audited": 0.7, "Adopted": 0.9, "Filed": 1 };
        return { ratio: byStatus[latest[1]] ?? 0, detail: `FY ${latest[0]} status: ${latest[1]}` };
      }
      const rec = (D.admin.records || []).find((r) => /financial statement|audit/i.test(r[0] || ""));
      if (!rec) return { ratio: 0, detail: "No financial year recorded — add one under Finance → Annual Financial Statements" };
      return { ratio: rec[6] === "Current" ? 1 : 0.5, detail: `"${rec[0]}" record series status: ${rec[6]}` };
    },
    "Banking controls & signatories": (D) => {
      const hit = (D.admin.doa || []).some((r) => /bank|signat/i.test((r[0] || "") + (r[1] || "")));
      return { ratio: hit ? 1 : 0, detail: hit ? "Banking/signatory authority found in the delegation matrix" : "No banking or signatory delegation on file" };
    },
    "Budget vs actual monitored": (D) => {
      const cats = D.finance.categories || [];
      if (!cats.length) return { ratio: 0, detail: "No budget categories recorded" };
      const tracked = cats.filter((c) => (+c[2] || 0) > 0).length;
      return { ratio: tracked / cats.length, detail: `${tracked}/${cats.length} budget categor(y/ies) have actuals recorded` };
    },
  },
  "Land & Assets": {
    "Land parcels registered & mapped": (D) => {
      const l = D.assets.land || [];
      if (!l.length) return { ratio: 0, detail: "No land parcels recorded" };
      const mapped = l.filter((r) => (+r[2] || 0) > 0).length;
      return { ratio: mapped / l.length, detail: `${mapped}/${l.length} parcel(s) have a recorded extent (ha)` };
    },
    "Allocations documented": (D) => {
      const n = (D.assets.allocations || []).length;
      return { ratio: Math.min(1, n / 5), detail: `${n} allocation(s) recorded (target 5+)` };
    },
    "Leases formalised & current": (D) => {
      const l = D.assets.leases || [];
      if (!l.length) return { ratio: 0, detail: "No leases recorded" };
      const active = l.filter((r) => r[7] === "Active").length;
      return { ratio: active / l.length, detail: `${active}/${l.length} lease(s) active` };
    },
    "Asset register maintained": (D) => {
      const n = (D.assets.infrastructure || []).length;
      return { ratio: Math.min(1, n / 5), detail: `${n} infrastructure asset(s) recorded (target 5+)` };
    },
    "Maintenance plan in place": (D) => {
      const m = D.assets.maintenance || [];
      if (!m.length) return { ratio: 0, detail: "No maintenance tasks recorded" };
      const now = Date.now();
      const ok = m.filter((r) => r[7] === "Completed" || !r[3] || new Date(r[3]).getTime() >= now).length;
      return { ratio: ok / m.length, detail: `${ok}/${m.length} maintenance task(s) completed or not yet due` };
    },
  },
  Productivity: {
    "Productive enterprises identified": (D) => {
      const n = (D.productivity.enterprises || []).length;
      return { ratio: Math.min(1, n / 3), detail: `${n} enterprise(s) identified (target 3+)` };
    },
    "Land under active production": (D) => {
      const e = D.productivity.enterprises || [];
      if (!e.length) return { ratio: 0, detail: "No enterprises recorded" };
      const active = e.filter((r) => r[6] === "Active").length;
      return { ratio: active / e.length, detail: `${active}/${e.length} enterprise(s) active` };
    },
    "Production records kept": (D) => {
      const n = (D.productivity.records || []).length;
      return { ratio: Math.min(1, n / 6), detail: `${n} production record(s) logged (target 6+)` };
    },
    "Cost of production tracked": (D) => {
      const recs = D.productivity.records || [];
      const hit = recs.some((r) => (+r[6] || 0) > 0);
      return { ratio: hit ? 1 : 0, detail: hit ? "Cost figures present on production records" : "No cost figures recorded on production records" };
    },
    "Water use secured": (D) => {
      const w = D.productivity.water || [];
      if (!w.length) return { ratio: 0, detail: "No water sources recorded" };
      const lic = w.filter((r) => (r[4] || "").trim()).length;
      return { ratio: lic / w.length, detail: `${lic}/${w.length} water source(s) have a licence reference` };
    },
  },
  Commercialisation: {
    "Market linkages established": (D) => {
      const n = (D.commercial.markets || []).length;
      return { ratio: n > 0 ? 1 : 0, detail: n > 0 ? `${n} market link(s) recorded` : "No market links recorded" };
    },
    "Off-take / sales agreements": (D) => {
      const m = D.commercial.markets || [];
      if (!m.length) return { ratio: 0, detail: "No market links recorded" };
      const ag = m.filter((r) => r[5] && r[5] !== "None").length;
      return { ratio: ag / m.length, detail: `${ag}/${m.length} market link(s) have an agreement in place` };
    },
    "Partnerships formalised": (D) => {
      const p = D.commercial.partnerships || [];
      if (!p.length) return { ratio: 0, detail: "No partnerships recorded" };
      const active = p.filter((r) => r[5] === "Active").length;
      return { ratio: active / p.length, detail: `${active}/${p.length} partnership(s) active` };
    },
    "Revenue diversification": (D) => {
      const rev = D.commercial.revenue || [];
      const active = rev.filter((r) => r[3] && r[4] === "Active");
      const distinct = new Set(active.map((r) => r[1])).size;
      return { ratio: Math.min(1, distinct / 3), detail: `${distinct} distinct active recurring revenue source(s) (target 3+)` };
    },
  },
  Compliance: {
    "Statutory returns filed (CIPC / SARS)": (D) => {
      const c = (D.governance.calendar || []).filter((r) => r[1] === "Statutory");
      if (!c.length) return { ratio: 0, detail: "No statutory items tracked on the governance calendar" };
      const done = c.filter((r) => r[5] === "Done").length;
      return { ratio: done / c.length, detail: `${done}/${c.length} statutory calendar item(s) done` };
    },
    "Regulatory permits current": (D) => {
      const p = D.assets.permits || [];
      if (!p.length) return { ratio: 0, detail: "No permits recorded" };
      const valid = p.filter((r) => r[2] === "Valid").length;
      return { ratio: valid / p.length, detail: `${valid}/${p.length} permit(s) valid` };
    },
    "Reporting to DALRRD": (D) => {
      // the Gov. Reports register is the source of truth once the CPA uses it
      const gr = (D.governance.reports || []).filter((r) => r[2] !== "Programme"
        && (GOV_DONE.includes(r[5]) || (r[4] && new Date(r[4] + "T00:00:00") <= new Date(Date.now() + 60 * 86400000))));
      if (gr.length) {
        const filed = gr.filter((r) => GOV_DONE.includes(r[5])).length;
        const late = gr.filter((r) => govEff(r) === "Overdue").length;
        return { ratio: filed / gr.length, detail: `${filed}/${gr.length} Department return(s) filed${late ? `, ${late} overdue` : ""} (Governance → Gov. Reports)` };
      }
      const c = (D.governance.calendar || []).filter((r) => /dalrrd/i.test(r[0] || "") || r[1] === "Reporting");
      if (!c.length) return { ratio: 0, detail: "No DALRRD/reporting items tracked on the governance calendar" };
      const done = c.filter((r) => r[5] === "Done").length;
      return { ratio: done / c.length, detail: `${done}/${c.length} DALRRD/reporting item(s) done` };
    },
    "Policy framework adopted": (D) => {
      const p = D.admin.policies || [];
      if (!p.length) return { ratio: 0, detail: "No policies recorded" };
      const adopted = p.filter((r) => r[6] === "Adopted").length;
      return { ratio: adopted / p.length, detail: `${adopted}/${p.length} polic(y/ies) adopted` };
    },
  },
  "Investment readiness": {
    "Business plan / strategy adopted": (D) => {
      const hit = (D.projects || []).some((r) => ["Approved", "Funded"].includes(r[6]));
      return { ratio: hit ? 1 : 0, detail: hit ? "At least one project has an approved/funded business case" : "No project has an approved or funded business case" };
    },
    "Financials investment-grade": (D) => {
      const hit = (D.commercial.revenue || []).some((r) => r[3] && r[4] === "Active" && !/grant/i.test((r[0] || "") + (r[1] || "")));
      return { ratio: hit ? 1 : 0, detail: hit ? "At least one active, recurring, non-grant revenue stream" : "No active recurring non-grant revenue stream found" };
    },
    "Governance investment-grade": (D) => {
      const gov = (D.score.domains || []).find((x) => x.name === "Governance");
      if (!gov) return { ratio: 0, detail: "Governance domain not found" };
      const sc = domainScore(gov);
      return { ratio: sc / (gov.weight || 1), detail: `Governance domain scoring ${sc}/${gov.weight}` };
    },
    "Funding pipeline identified": (D) => {
      const hit = (D.projects || []).some((r) => (r[7] || "").trim());
      return { ratio: hit ? 1 : 0, detail: hit ? "At least one project has a named funder" : "No project has a named funder" };
    },
  },
};
/* Recomputes every unlocked criterion from AUTO_SCORE_RULES and rolls the
   result up into each "detailed" domain's total. Returns true if anything
   changed, so callers know whether the result needs persisting. Criteria
   with no matching rule (custom/renamed criteria) and any locked by a CPA
   via editDomain() are left untouched. */
function syncAutoScore() {
  if (!DATA || !DATA.score) return false;
  let changed = false;
  (DATA.score.criteria || []).forEach((c) => {
    if (c.locked) return;
    const rule = AUTO_SCORE_RULES[c.domain] && AUTO_SCORE_RULES[c.domain][c.name];
    if (!rule) return;
    let result;
    try { result = rule(DATA); } catch (e) { return; }
    if (!result) return;
    const val = Math.round(Math.max(0, Math.min(1, result.ratio)) * c.weight * 100) / 100;
    if (Math.abs((+c.achieved || 0) - val) > 0.005 || c.note !== result.detail) {
      c.achieved = val; c.note = result.detail; changed = true;
    }
  });
  (DATA.score.domains || []).forEach((d) => {
    if (!d.detailed) return;
    const crits = critFor(d.name);
    if (!crits.length) return;
    const total = Math.round(crits.reduce((s, c) => s + (+c.achieved || 0), 0));
    if (total !== (+d.achieved || 0)) { d.achieved = total; changed = true; }
  });
  return changed;
}

/* ============ Institutional Performance ============ */
function critFor(name) { return (DATA.score.criteria || []).filter((c) => c.domain === name); }
function domainScore(d) {
  if (d.detailed) return Math.round(critFor(d.name).reduce((s, c) => s + (+c.achieved || 0), 0));
  return +d.achieved || 0;
}
function renderScore() {
  const total = DATA.score.domains.reduce((s, d) => s + domainScore(d), 0);
  const band = maturityBand(total);
  $("score-gauge").innerHTML = scoreGauge(total, 100);
  $("score-band-pill").textContent = band.name + " maturity band";
  const sd = $("score-doc-btn");
  if (sd) sd.textContent = "Assessment doc" + (docCount("score", null) ? ` · ${docCount("score", null)}` : "");

  $("score-domains").innerHTML = DATA.score.domains.map((d) => {
    const sc = domainScore(d);
    const pct = Math.round((sc / (d.weight || 1)) * 100);
    const crits = critFor(d.name);
    const rows = d.detailed && crits.length ? `<ul class="crit-list">${crits.map((c) => {
      const cp = Math.round((+c.achieved || 0) / (c.weight || 1) * 100);
      const hasRule = AUTO_SCORE_RULES[d.name] && AUTO_SCORE_RULES[d.name][c.name];
      const tag = hasRule ? (c.locked ? ` <span class="pill neutral" style="font-size:9px;" title="Manually overridden">manual</span>`
        : ` <span class="pill good" style="font-size:9px;" title="${esc(c.note || "")}">auto</span>`) : "";
      return `<li><span class="crit-name">${esc(c.name)}${tag}</span>
        <span class="bar-track sm"><span class="bar-fill ${healthTone(cp)}" style="width:${Math.max(3, cp)}%"></span></span>
        <span class="mono crit-val">${(+c.achieved || 0)}/${c.weight}</span></li>`;
    }).join("")}</ul>` : "";
    return `<div class="domain-card">
      <div class="dc-head">
        <div><h3>${esc(d.name)}</h3><span class="hint">${d.detailed ? crits.length + " criteria" : "single score"}</span></div>
        <div class="dc-score"><span class="num">${sc}</span><span class="mono">/${d.weight}</span>
          <button class="btn dc-edit" data-domain="${esc(d.name)}" type="button">Score</button></div>
      </div>
      <div class="bar-track"><div class="bar-fill ${healthTone(pct)}" style="width:${Math.max(3, pct)}%"></div></div>
      ${rows}
    </div>`;
  }).join("");
  $("score-domains").querySelectorAll(".dc-edit").forEach((b) => (b.onclick = () => editDomain(b.dataset.domain)));

  $("score-bands").innerHTML = DATA.score.bands.map(([b, r, dsc]) => {
    const here = b === band.name;
    return `<tr${here ? ' style="background:var(--brand-tint);"' : ""}>
      <td style="font-weight:700;">${esc(b)}${here ? ' &nbsp;<span class="pill brand">Current</span>' : ""}</td>
      <td class="mono">${esc(r)}</td><td style="color:var(--ink-2);">${esc(dsc)}</td></tr>`;
  }).join("");
}
/* Criteria with a rule in AUTO_SCORE_RULES are, by default, computed live
   from the CPA's own registers (see syncAutoScore) — shown here read-only
   with the auto-scan's rationale. A CPA that disagrees can switch a
   criterion to "Manual override"; that takes one extra save to unlock the
   number field (this modal has no live re-render), which the mode-select's
   own label makes explicit rather than surprising. Criteria with no rule
   (a renamed or custom criterion) work exactly as before — plain manual entry. */
function editDomain(name) {
  const d = DATA.score.domains.find((x) => x.name === name);
  if (!d) return;
  const crits = critFor(name);
  const rules = AUTO_SCORE_RULES[name] || {};
  const fields = [
    { key: "detailed", label: "Scoring method", type: "select", options: ["Single score", "Detailed rubric"],
      value: d.detailed ? "Detailed rubric" : "Single score" },
  ];
  crits.forEach((c, i) => {
    const rule = rules[c.name];
    if (rule && !c.locked) {
      fields.push({ key: "mode" + i, label: `${c.name} (of ${c.weight})`, type: "select",
        options: ["Auto from data (recommended)", "Manual override — save once to unlock"],
        value: "Auto from data (recommended)" });
      fields.push({ key: "info" + i, label: "  ↳ auto-scan result", type: "info",
        value: `${(+c.achieved || 0)}/${c.weight} — ${c.note || "no data yet"}` });
    } else if (rule && c.locked) {
      fields.push({ key: "mode" + i, label: `${c.name} (of ${c.weight})`, type: "select",
        options: ["Manual override", "Auto from data (recommended)"], value: "Manual override" });
      fields.push({ key: "c" + i, label: "  ↳ manually-set value", type: "number", value: +c.achieved || 0 });
    } else {
      fields.push({ key: "c" + i, label: `${c.name} (of ${c.weight})`, type: "number", value: +c.achieved || 0 });
    }
  });
  fields.push({ key: "single", label: `Overall domain score (of ${d.weight}) — used for "Single score"`, type: "number", value: +d.achieved || 0 });
  openModal(`Score — ${name}`, fields, (out) => {
    d.detailed = out.detailed === "Detailed rubric";
    crits.forEach((c, i) => {
      const rule = rules[c.name];
      if (rule) c.locked = (out["mode" + i] || "").startsWith("Manual");
      if (!rule || c.locked) {
        const v = parseFloat(out["c" + i]);
        if (!isNaN(v)) c.achieved = Math.max(0, Math.min(c.weight, v));
      }
    });
    let sv = parseFloat(out.single);
    if (!isNaN(sv)) d.achieved = Math.max(0, Math.min(d.weight, sv));
    syncAutoScore();
    if (d.detailed && crits.length) d.achieved = Math.round(crits.reduce((s, c) => s + (+c.achieved || 0), 0));
    commit("score");
  });
}

/* ============ Productivity Centre (scaffold) ============ */
const PROD_TABS = [
  { id: "crops", label: "Crops" }, { id: "orchards", label: "Orchards" }, { id: "timber", label: "Timber" },
  { id: "livestock", label: "Livestock" }, { id: "water", label: "Water" }, { id: "labour", label: "Labour" },
  { id: "inputs", label: "Inputs" }, { id: "harvest", label: "Harvest" }, { id: "sales", label: "Sales" },
  { id: "cop", label: "Cost of Production" },
];
const ETYPE_BY_TAB = { crops: "Crop", orchards: "Orchard", timber: "Timber", livestock: "Livestock" };
const RTYPE_BY_TAB = { labour: "Labour", inputs: "Inputs", harvest: "Harvest", sales: "Sales" };
const ENTERPRISE_STATUSES = ["Planned", "Active", "Fallow", "Closed"];
const WATER_SOURCES = ["Borehole", "River", "Dam", "Municipal", "Rainwater"];

function renderProductivity() {
  const strip = $("productivity-subtabs");
  strip.innerHTML = subtabStrip("productivity", PROD_TABS);
  wireSubtabs(strip);
  const cur = SUBTAB.productivity || "crops";
  const host = $("productivity-body");
  if (ETYPE_BY_TAB[cur]) renderProdEnterprise(host, ETYPE_BY_TAB[cur]);
  else if (RTYPE_BY_TAB[cur]) renderProdRecords(host, RTYPE_BY_TAB[cur]);
  else if (cur === "water") renderProdWater(host);
  else renderProdCOP(host);
}
function renderProdEnterprise(host, etype) {
  const all = DATA.productivity.enterprises || [];
  const rows = all.filter((r) => r[0] === etype);
  const label = { Crop: "Crop", Orchard: "Orchard", Timber: "Timber", Livestock: "Livestock" }[etype];
  mountRegister(host, {
    title: label + " Enterprises", importKey: "prod_enterprises",
    hint: `${label} production units — area, scale and who runs each.`,
    stats: () => [
      statTile(label + " units", rows.length, "On record", ""),
      statTile("Active", rows.filter((r) => r[6] === "Active").length, "Currently producing", "good"),
      statTile("Area", rows.reduce((s, r) => s + (+r[3] || 0), 0).toLocaleString() + " ha", "Under this enterprise type", ""),
      statTile("Planned", rows.filter((r) => r[6] === "Planned").length, "Not yet started", rows.filter((r) => r[6] === "Planned").length ? "warning" : "good"),
    ],
    columns: [{ label: "Name" }, { label: "Portion" }, { label: "Area (ha)", cls: "num" }, { label: "Scale" }, { label: "Manager / operator" }, { label: "Status" }],
    rows: () => rows,
    empty: `No ${label.toLowerCase()} enterprises recorded.`,
    cell: (r) => [`<span style="font-weight:600;">${esc(r[1])}</span>`, esc(r[2]), `<span class="mono">${(+r[3] || 0).toLocaleString()}</span>`,
      esc(r[4]), esc(r[5]), statusPill(r[6])],
    manage: () => listEditor(PROD_EDITORS.enterprises(etype)),
  });
}
function renderProdWater(host) {
  const w = DATA.productivity.water || [];
  const over = w.filter((r) => (+r[2] || 0) > 0 && (+r[3] || 0) > (+r[2] || 0)).length;
  const nearLimit = w.filter((r) => (+r[2] || 0) > 0 && (+r[3] || 0) / (+r[2] || 1) >= 0.9 && (+r[3] || 0) <= (+r[2] || 0)).length;
  mountRegister(host, {
    title: "Water Sources", importKey: "prod_water",
    hint: "Boreholes, river abstraction and storage — licensed allocation vs actual use.",
    stats: () => [
      statTile("Sources", w.length, "On record", ""),
      statTile("Licensed allocation", w.reduce((s, r) => s + (+r[2] || 0), 0).toLocaleString() + " m³", "Total per year", ""),
      statTile("Recorded use", w.reduce((s, r) => s + (+r[3] || 0), 0).toLocaleString() + " m³", "Against allocation", ""),
      statTile("Over / near limit", (over + nearLimit), over ? "Over-abstraction risk" : "Monitor in summer", over ? "critical" : nearLimit ? "warning" : "good"),
    ],
    columns: [{ label: "Source" }, { label: "Type" }, { label: "Allocation (m³/yr)", cls: "num" }, { label: "Used (m³)", cls: "num" }, { label: "Used %", cls: "num" }, { label: "Licence ref." }, { label: "Status" }],
    rows: () => w,
    empty: "No water sources recorded.",
    cell: (r) => {
      const pct = (+r[2] || 0) ? Math.round((+r[3] || 0) / (+r[2] || 1) * 100) : 0;
      return [`<span style="font-weight:600;">${esc(r[0])}</span>`, `<span class="pill neutral">${esc(r[1])}</span>`,
        `<span class="mono">${(+r[2] || 0).toLocaleString()}</span>`, `<span class="mono">${(+r[3] || 0).toLocaleString()}</span>`,
        `<span class="mono" style="${pct > 100 ? "color:var(--status-critical);font-weight:700;" : pct >= 90 ? "color:var(--status-warning);" : ""}">${(+r[2] || 0) ? pct + "%" : "—"}</span>`,
        `<span class="mono">${esc(r[4])}</span>`, statusPill(r[5])];
    },
    manage: () => listEditor(PROD_EDITORS.water()),
  });
}
function renderProdRecords(host, rtype) {
  const all = DATA.productivity.records || [];
  const rows = all.filter((r) => r[0] === rtype);
  const total = rows.reduce((s, r) => s + (+r[6] || 0), 0);
  const label = { Labour: "Labour", Inputs: "Input", Harvest: "Harvest", Sales: "Sales" }[rtype];
  mountRegister(host, {
    title: label + " Records", importKey: "prod_records",
    hint: {
      Labour: "Wages and stipends paid on production activities.",
      Inputs: "Seed, fertiliser, feed, chemicals and other production inputs.",
      Harvest: "Recorded output by enterprise and period.",
      Sales: "Revenue from produce, livestock and timber.",
    }[rtype],
    stats: () => [
      statTile("Entries", rows.length, `${label} records`, ""),
      statTile(rtype === "Sales" ? "Revenue" : rtype === "Harvest" ? "Records" : "Cost", rtype === "Harvest" ? rows.length : fmtR(total), "This period set", rtype === "Sales" ? "good" : ""),
      statTile("Enterprises covered", new Set(rows.map((r) => r[1]).filter(Boolean)).size, "Distinct", ""),
      statTile("Latest period", rows.length ? esc(rows[rows.length - 1][2] || "—") : "—", "Most recent entry", ""),
    ],
    columns: [{ label: "Enterprise" }, { label: "Period" }, { label: "Description" }, { label: "Quantity", cls: "num" }, { label: "Unit" }, { label: rtype === "Sales" ? "Revenue" : "Amount", cls: "num" }],
    rows: () => rows,
    empty: `No ${label.toLowerCase()} records recorded.`,
    cell: (r) => [`<span style="font-weight:600;">${esc(r[1])}</span>`, `<span class="mono">${esc(r[2])}</span>`,
      `<span style="color:var(--ink-2);">${esc(r[3])}</span>`, `<span class="mono">${(+r[4] || 0).toLocaleString()}</span>`, esc(r[5]),
      `<span class="mono">${(+r[6] || 0) ? (+r[6]).toLocaleString() : "—"}</span>`],
    manage: () => listEditor(PROD_EDITORS.records(rtype)),
  });
}
function renderProdCOP(host) {
  const ent = DATA.productivity.enterprises || [];
  const rec = DATA.productivity.records || [];
  const names = [...new Set([...ent.map((e) => e[1]), ...rec.map((r) => r[1])].filter(Boolean))];
  const sum = (name, type) => rec.filter((r) => r[1] === name && r[0] === type).reduce((s, r) => s + (+r[6] || 0), 0);
  const rows = names.map((name) => {
    const inputs = sum(name, "Inputs"), labour = sum(name, "Labour"), sales = sum(name, "Sales");
    const cost = inputs + labour;
    return { name, inputs, labour, cost, sales, margin: sales - cost };
  });
  const tCost = rows.reduce((s, r) => s + r.cost, 0), tSales = rows.reduce((s, r) => s + r.sales, 0);
  host.innerHTML = `
    <div class="grid grid-4">
      ${statTile("Enterprises", rows.length, "With cost or sales data", "")}
      ${statTile("Cost of production", fmtR(tCost), "Inputs + labour recorded", "")}
      ${statTile("Enterprise revenue", fmtR(tSales), "Sales recorded", "good")}
      ${statTile("Gross margin", fmtR(tSales - tCost), tSales - tCost >= 0 ? "surplus" : "deficit", tSales - tCost >= 0 ? "good" : "critical")}
    </div>
    <div class="card-head" style="margin:18px 0 10px;"><div><h3 style="font-size:13px;">Cost of production by enterprise</h3>
      <span class="hint">Computed from the Inputs, Labour and Sales records.</span></div></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Enterprise</th><th class="num">Inputs</th><th class="num">Labour</th><th class="num">Total cost</th><th class="num">Sales</th><th class="num">Margin</th></tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr>
        <td style="font-weight:600;">${esc(r.name)}</td>
        <td class="num mono">${r.inputs.toLocaleString()}</td>
        <td class="num mono">${r.labour.toLocaleString()}</td>
        <td class="num mono">${r.cost.toLocaleString()}</td>
        <td class="num mono">${r.sales.toLocaleString()}</td>
        <td class="num mono" style="${r.margin < 0 ? "color:var(--status-critical);font-weight:700;" : "color:var(--status-good);"}">${r.margin.toLocaleString()}</td>
      </tr>`).join("") : emptyRow(6, "No production records yet — capture Inputs, Labour and Sales.")}</tbody>
    </table></div>`;
}
function comingSoon(title, items, foot) {
  return `<div class="card coming-soon">
    <h3>${esc(title)} — being built</h3>
    <p class="hint">This register is part of the CPA360™ build sequence. It will capture:</p>
    <ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
    ${foot ? `<p class="hint" style="margin-top:10px;">${esc(foot)}</p>` : ""}
  </div>`;
}

const RENDERERS = {
  exec: () => { renderExec(); ensureDashLayout(); }, score: renderScore, journey: renderJourney,
  profile: renderProfile, beneficiary: renderBeneficiary, administration: renderAdministration, hr: renderHR,
  finance: renderFinance, tenders: renderTenders, assets: renderAssets, productivity: renderProductivity, projects: renderProjects,
  masterfile: renderMasterFile, actions: renderActions, impact: renderImpact, gallery: renderGallery,
  communication: renderCommunicationView,
};

/* Communication hub lives in communication.js; this hands it the live data + the shared UI helpers. */
const commCtx = () => ({
  orgId, canEdit: CAN_EDIT, isAdmin: ROLE === "admin" || ROLE === "owner",
  cpa: () => DATA.cpa, register: () => DATA.beneficiaryCentre.register, roles: () => HOUSEHOLD_ROLES.filter(Boolean),
  notices: () => DATA.deathNotices || [], resolveNotice: resolveDeathNotice,
  strip: $("comm-subtabs"), body: $("comm-body"), rerender: () => renderCurrent(),
  h: { esc, toast, pill, statTile, stateHtml, govModal, confirmModal, subtabStrip, wireSubtabs, SUBTAB, waNumber, prettyCell, printHtmlDoc, sigImg, chairName },
});
function renderCommunicationView() { renderCommunication(commCtx()); }
function renderTenders() {
  renderTenderCentre($("tenders-subtabs"), $("tenders-body"), {
    data: () => DATA, canEdit: CAN_EDIT, commit, rerender: () => renderCurrent(),
    subtab: () => SUBTAB.tenders, setSubtab: (id) => { SUBTAB.tenders = id; },
    signers: () => ({ chair: chairName(), secretary: secName(), treasurer: signerName(/treasur/i, /assistant|deputy/i) }),
    h: { esc, statTile, statusPill, pill, toast, fmtR, fmtDay, openModal, confirmModal, docChip, wireDocChips, mountRegister, subtabStrip, wireSubtabs },
  });
}

/* Condolence notices: marking a member Deceased (by any route) queues ONE notice for the CPA to
   review and send — nothing goes out without a person confirming. See communication.js. */
async function resolveDeathNotice(id, status, messageId) {
  await repo.resolveDeathNotice(id, status, messageId);
  DATA.deathNotices = (DATA.deathNotices || []).filter((n) => n.id !== id);
  renderCurrent(); if (onChange) onChange();
}
async function queueDeathNotices(newlyDeceased) {
  const made = [];
  for (const r of newlyDeceased) {
    try { const n = await repo.addDeathNotice(orgId, r._id, r[1]); if (n) made.push(n); } catch (e) { /* the status change itself is already saved */ }
  }
  // a member put back to a non-Deceased status cancels their waiting notice
  for (const n of [...(DATA.deathNotices || [])]) {
    const row = (DATA.beneficiaryCentre.register || []).find((x) => x._id === n.beneficiary_id);
    if (row && row[8] !== "Deceased") { try { await resolveDeathNotice(n.id, "dismissed"); } catch (e) {} }
  }
  if (!made.length) return;
  DATA.deathNotices = (DATA.deathNotices || []).concat(made);
  renderCurrent(); if (onChange) onChange();
  if (made.length === 1) setTimeout(() => openDeathNotice(commCtx(), made[0]), 250);
  else toast(`${made.length} members marked Deceased — condolence notices are waiting in Communication.`);
}

/* CSV import specs — map spreadsheet columns onto each collection's row shape */
const IMPORT = {
  actions: {
    title: "actions", section: "actions", arr: () => DATA.actions,
    targets: [
      { k: "ref", label: "Ref" }, { k: "category", label: "Category" },
      { k: "description", label: "Action", required: true }, { k: "owner", label: "Owner" },
      { k: "due", label: "Due date" }, { k: "status", label: "Status" },
    ],
    make: (v) => {
      const r = [v.ref || nextActionRef(), v.category || "Governance", v.description,
        v.owner || "", v.due || "", ACTION_STATUSES.includes(v.status) ? v.status : "Not Started"];
      return r;
    },
  },
  committee: {
    title: "EXCO & office bearers", section: "committee", arr: () => DATA.committee,
    targets: [{ k: "body", label: "Body (EXCO / Office Bearer)" }, { k: "role", label: "Role", required: true },
      { k: "name", label: "Name", required: true }, { k: "term", label: "Term" }],
    make: (v) => [v.role, v.name, v.term || "", v.body || "EXCO"],
  },
  gov_committees: {
    title: "sub-committees", section: "gov_committees", arr: () => DATA.governance.committees,
    targets: [{ k: "name", label: "Committee", required: true }, { k: "mandate", label: "Mandate" }, { k: "chair", label: "Chair" },
      { k: "members", label: "Members" }, { k: "cadence", label: "Cadence" }, { k: "status", label: "Status" }],
    make: (v) => [v.name, v.mandate || "", v.chair || "", parseFloat(v.members) || 0, v.cadence || "", v.status || "Active"],
  },
  gov_resolutions: {
    title: "resolutions", section: "gov_resolutions", arr: () => DATA.governance.resolutions,
    targets: [{ k: "ref", label: "Ref" }, { k: "date", label: "Date" }, { k: "meeting", label: "Meeting" },
      { k: "decision", label: "Decision", required: true }, { k: "responsible", label: "Responsible" },
      { k: "due", label: "Due date" }, { k: "status", label: "Status" }],
    make: (v) => [v.ref || "", v.date || "", v.meeting || "", v.decision, v.responsible || "", v.due || "", v.status || "Open"],
  },
  gov_meetings: {
    title: "meetings", section: "gov_meetings", arr: () => DATA.governance.meetings,
    targets: [{ k: "kind", label: "Type (EXCO / AGM / SGM)" }, { k: "date", label: "Date", required: true }, { k: "venue", label: "Venue" },
      { k: "quorum", label: "Quorum" }, { k: "attendance", label: "Attendance" }, { k: "minutes", label: "Minutes status" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.kind || "EXCO", v.date || "", v.venue || "", v.quorum || "", parseFloat(v.attendance) || 0, v.minutes || "Pending", v.notes || ""],
  },
  gov_coi: {
    title: "conflict-of-interest declarations", section: "gov_coi", arr: () => DATA.governance.coi,
    targets: [{ k: "member", label: "Member", required: true }, { k: "position", label: "Position" }, { k: "interest", label: "Interest" },
      { k: "nature", label: "Nature" }, { k: "declared", label: "Declared on" }, { k: "status", label: "Status" }],
    make: (v) => [v.member, v.position || "", v.interest || "", v.nature || "", v.declared || "", v.status || "Declared"],
  },
  gov_calendar: {
    title: "governance calendar", section: "gov_calendar", arr: () => DATA.governance.calendar,
    targets: [{ k: "item", label: "Item", required: true }, { k: "category", label: "Category" }, { k: "due", label: "Due date" },
      { k: "recurrence", label: "Recurrence" }, { k: "responsible", label: "Responsible" }, { k: "status", label: "Status" }],
    make: (v) => [v.item, v.category || "Statutory", v.due || "", v.recurrence || "", v.responsible || "", v.status || "Upcoming"],
  },
  beneficiaries: {
    title: "beneficiaries", section: "beneficiaries", arr: () => DATA.beneficiaryCentre.register,
    targets: [{ k: "ref", label: "Register no." }, { k: "name", label: "Full name", required: true }, { k: "gender", label: "Gender" },
      { k: "dob", label: "Date of birth" }, { k: "idm", label: "ID (masked)" }, { k: "hh", label: "Household ref" },
      { k: "role", label: "Family position (ODI / Family Representative / 1st-7th Descendant)" },
      { k: "contact", label: "Contact" }, { k: "joined", label: "Joined on" }, { k: "status", label: "Status" }, { k: "verif", label: "Verification" }],
    make: (v) => [v.ref || "", v.name, v.gender || "", v.dob || dobFromSaId(v.idm), maskId(v.idm), v.hh || "", v.contact || "", v.joined || "",
      ["Active", "Deceased", "Removed", "Transferred"].includes(v.status) ? v.status : "Active",
      ["Verified", "Pending", "Disputed", "Rejected"].includes(v.verif) ? v.verif : "Pending", "",
      HOUSEHOLD_ROLES.includes(v.role) ? v.role : (v.role || "")],
  },
  households: {
    title: "households", section: "households", arr: () => DATA.beneficiaryCentre.households,
    targets: [
      { k: "ref", label: "Household ref (blank = auto MCPA-###)" },
      { k: "famrep", label: "Family Representative" },
      { k: "odi", label: "ODI", required: true },
      { k: "odiId", label: "ID no. of ODI (auto-masked)" },
      { k: "d1", label: "1st Descendant" }, { k: "d1id", label: "ID: 1st Descendant (auto-masked)" },
      { k: "d2", label: "2nd Descendant" }, { k: "d2id", label: "ID 2nd Descendant (auto-masked)" },
      { k: "d3", label: "3rd Descendants" }, { k: "d3id", label: "ID 3rd Descendant (auto-masked)" },
      { k: "d4", label: "4th Descendants" }, { k: "d4id", label: "ID 4th Descendants (auto-masked)" },
      { k: "d5", label: "5th Descendant" }, { k: "d5id", label: "ID: 5th Descendant (auto-masked)" },
      { k: "d6", label: "6th Descendant" }, { k: "d6id", label: "ID: 6th Descendant (auto-masked)" },
      { k: "d7", label: "7th Descendant" }, { k: "d7id", label: "ID: 7th Descendant (auto-masked)" },
      { k: "status", label: "Status" }, { k: "resident", label: "Dwells on the farm / in the community (Yes/No)" },
    ],
    make: (v, idx) => [
      (v.ref || "").trim() || `MCPA-${String(householdMaxSeq() + 1 + idx).padStart(3, "0")}`,
      v.famrep || "", v.odi, maskId(v.odiId),
      v.d1 || "", maskId(v.d1id), v.d2 || "", maskId(v.d2id), v.d3 || "", maskId(v.d3id), v.d4 || "", maskId(v.d4id),
      v.status || "Active", !/^(no|n|false|0)$/i.test((v.resident || "").trim()),
      "", "", "", "Pending", "", "", "", "", false, "",
      v.d5 || "", maskId(v.d5id), v.d6 || "", maskId(v.d6id), v.d7 || "", maskId(v.d7id),
    ],
    // Every household imported here has its own family tree — extract the ODI, Family
    // Representative and each descendant straight into the Master Register too, so one
    // upload correctly produces both the household record AND the individual beneficiaries.
    afterImport: (builtRows) => {
      const reg = DATA.beneficiaryCentre.register;
      let created = 0, updated = 0;
      let review = 0;
      builtRows.forEach((h) => { const r = extractOneHousehold(h, reg); created += r.created; updated += r.updated; review += r.review; });
      if (!created && !updated) return review ? ` ${review} people may already be on the register — check them by hand.` : "";
      commit("beneficiaries");
      return ` Also added ${created} new beneficiar${created === 1 ? "y" : "ies"} to the Master Register${updated ? ` and filled in ${updated} ID ending${updated === 1 ? "" : "s"}` : ""}.${review ? ` ${review} may already be on the register — check them by hand.` : ""}`;
    },
  },
  succession_cases: {
    title: "succession cases", section: "succession_cases", arr: () => DATA.beneficiaryCentre.succession,
    targets: [{ k: "dref", label: "Deceased ref" }, { k: "dname", label: "Deceased name", required: true }, { k: "dod", label: "Date of death" },
      { k: "succ", label: "Successor" }, { k: "rel", label: "Relationship" }, { k: "lodged", label: "Lodged on" }, { k: "status", label: "Status" }],
    make: (v) => [v.dref || "", v.dname, v.dod || "", v.succ || "", v.rel || "", v.lodged || "", v.status || "Lodged", ""],
  },
  beneficiary_disputes: {
    title: "duplicate / conflict cases", section: "beneficiary_disputes", arr: () => DATA.beneficiaryCentre.disputes,
    targets: [{ k: "ref", label: "Case ref" }, { k: "dtype", label: "Type" }, { k: "parties", label: "Parties" },
      { k: "desc", label: "Description" }, { k: "raised", label: "Raised on" }, { k: "status", label: "Status" }],
    make: (v) => [v.ref || "", v.dtype || "Duplicate", v.parties || "", v.desc || "", v.raised || "", v.status || "Open", ""],
  },
  fin_transactions: {
    title: "transactions", section: "fin_transactions", arr: () => DATA.finProc.transactions,
    targets: [{ k: "date", label: "Date" }, { k: "desc", label: "Description", required: true }, { k: "cat", label: "Category" },
      { k: "type", label: "Type (Income/Expense)" }, { k: "amount", label: "Amount" }, { k: "method", label: "Method" }, { k: "ref", label: "Reference" }],
    make: (v) => [v.date || "", v.desc, v.cat || "", /^i/i.test(v.type || "") ? "Income" : "Expense",
      parseFloat((v.amount || "").replace(/[^\d.-]/g, "")) || 0, v.method || "EFT", v.ref || "", false],
  },
  fin_bills: {
    title: "bills", section: "fin_bills", arr: () => DATA.finProc.bills,
    targets: [{ k: "ref", label: "Bill / invoice ref." }, { k: "billType", label: "Bill type (Municipality / Eskom / Water / ...)" },
      { k: "provider", label: "Provider", required: true }, { k: "account", label: "Account number" },
      { k: "billDate", label: "Bill date" }, { k: "dueDate", label: "Due date" },
      { k: "amount", label: "Amount" }, { k: "paid", label: "Paid to date" }, { k: "status", label: "Status" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.ref || "", BILL_TYPES.includes(v.billType) ? v.billType : "Other", v.provider, v.account || "",
      v.billDate || "", v.dueDate || "", parseFloat((v.amount || "").replace(/[^\d.-]/g, "")) || 0,
      parseFloat((v.paid || "").replace(/[^\d.-]/g, "")) || 0, BILL_STATUSES.includes(v.status) ? v.status : "Outstanding", v.notes || ""],
  },
  fin_quotes: {
    title: "quotes", section: "fin_quotes", arr: () => DATA.finProc.quotes,
    targets: [{ k: "reqRef", label: "Requisition ref." }, { k: "desc", label: "Description", required: true }, { k: "supplier", label: "Supplier" },
      { k: "amount", label: "Amount" }, { k: "date", label: "Quote date" }, { k: "selected", label: "Selected (Yes/No)" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.reqRef || "", v.desc, v.supplier || "", parseFloat((v.amount || "").replace(/[^\d.-]/g, "")) || 0,
      v.date || "", /^y/i.test(v.selected || ""), v.notes || ""],
  },
  fin_contracts: {
    title: "contracts", section: "fin_contracts", arr: () => DATA.finProc.contracts,
    targets: [{ k: "ref", label: "Contract ref." }, { k: "party", label: "Party", required: true }, { k: "purpose", label: "Purpose" }, { k: "type", label: "Type" },
      { k: "start", label: "Start date" }, { k: "end", label: "End date" }, { k: "value", label: "Value" }, { k: "renewal", label: "Renewal terms" },
      { k: "status", label: "Status" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.ref || "", v.party, v.purpose || "", v.type || "", v.start || "", v.end || "",
      parseFloat((v.value || "").replace(/[^\d.-]/g, "")) || 0, v.renewal || "", CONTRACT_STATUSES.includes(v.status) ? v.status : "Active", v.notes || ""],
  },
  fin_grn: {
    title: "goods/services received", section: "fin_grn", arr: () => DATA.finProc.grn,
    targets: [{ k: "ref", label: "GRN ref." }, { k: "poRef", label: "PO ref." }, { k: "desc", label: "Description", required: true }, { k: "date", label: "Received date" },
      { k: "by", label: "Received by" }, { k: "condition", label: "Condition" }, { k: "discrepancy", label: "Discrepancy" }, { k: "status", label: "Status" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.ref || "", v.poRef || "", v.desc, v.date || "", v.by || "", CONDITIONS.includes(v.condition) ? v.condition : "Good",
      v.discrepancy || "", GRN_STATUSES.includes(v.status) ? v.status : "Received", v.notes || ""],
  },
  fin_afs: {
    title: "annual financial statements", section: "fin_afs", arr: () => DATA.finProc.afs,
    targets: [{ k: "year", label: "Financial year", required: true }, { k: "status", label: "Status" }, { k: "auditor", label: "Auditor" },
      { k: "approved", label: "Approved by members on" }, { k: "dalrrd", label: "Filed with DALRRD on" }, { k: "cipc", label: "Filed with CIPC on" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.year, AFS_STATUSES.includes(v.status) ? v.status : "Draft", v.auditor || "", v.approved || "", v.dalrrd || "", v.cipc || "", v.notes || ""],
  },
  fin_member_pay: {
    title: "members' remuneration", section: "fin_member_pay", arr: () => DATA.finProc.memberPay,
    targets: [{ k: "name", label: "Member name", required: true }, { k: "role", label: "Role" }, { k: "type", label: "Payment type" }, { k: "amount", label: "Amount" },
      { k: "period", label: "Period" }, { k: "resolution", label: "Resolution ref." }, { k: "disclosed", label: "Disclosed at AGM (Yes/No)" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.name, v.role || "", MEMBER_PAY_TYPES.includes(v.type) ? v.type : "Sitting Allowance",
      parseFloat((v.amount || "").replace(/[^\d.-]/g, "")) || 0, v.period || "", v.resolution || "", /^y/i.test(v.disclosed || ""), v.notes || ""],
  },
  fin_bank_recon: {
    title: "bank reconciliations", section: "fin_bank_recon", arr: () => DATA.finProc.bankRecon,
    targets: [{ k: "period", label: "Period", required: true }, { k: "bank", label: "Bank balance" }, { k: "book", label: "Book balance" },
      { k: "prepared", label: "Prepared by" }, { k: "reviewed", label: "Reviewed by" }, { k: "status", label: "Status" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.period, parseFloat((v.bank || "").replace(/[^\d.-]/g, "")) || 0, parseFloat((v.book || "").replace(/[^\d.-]/g, "")) || 0,
      v.prepared || "", v.reviewed || "", BANKRECON_STATUSES.includes(v.status) ? v.status : "Draft", v.notes || ""],
  },
  fin_close: {
    title: "month-end close", section: "fin_close", arr: () => DATA.finProc.close,
    targets: [{ k: "period", label: "Period", required: true }, { k: "journals", label: "Journals posted (Yes/No)" }, { k: "accruals", label: "Accruals done (Yes/No)" },
      { k: "bankRec", label: "Bank rec done (Yes/No)" }, { k: "reports", label: "Reports issued (Yes/No)" }, { k: "signedBy", label: "Signed off by" },
      { k: "signedDate", label: "Sign-off date" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.period, /^y/i.test(v.journals || ""), /^y/i.test(v.accruals || ""), /^y/i.test(v.bankRec || ""), /^y/i.test(v.reports || ""),
      v.signedBy || "", v.signedDate || "", v.notes || ""],
  },
  proc_suppliers: {
    title: "suppliers", section: "proc_suppliers", arr: () => DATA.finProc.suppliers,
    targets: [{ k: "name", label: "Supplier", required: true }, { k: "cat", label: "Category" }, { k: "contact", label: "Contact" },
      { k: "reg", label: "Reg. no." }, { k: "tax", label: "Tax clearance" }, { k: "bee", label: "B-BBEE level" }, { k: "status", label: "Status" }],
    make: (v) => [v.name, v.cat || "", v.contact || "", v.reg || "", ["Valid", "Expired", "None"].includes(v.tax) ? v.tax : "None", v.bee || "", v.status || "Active"],
  },
  proc_requisitions: {
    title: "requisitions", section: "proc_requisitions", arr: () => DATA.finProc.requisitions,
    targets: [{ k: "ref", label: "Ref" }, { k: "date", label: "Date" }, { k: "desc", label: "Description", required: true },
      { k: "cat", label: "Category" }, { k: "amount", label: "Amount" }, { k: "by", label: "Requested by" }, { k: "appr", label: "Approved by" }, { k: "status", label: "Status" }],
    make: (v) => [v.ref || "", v.date || "", v.desc, v.cat || "", parseFloat((v.amount || "").replace(/[^\d.-]/g, "")) || 0,
      v.by || "", v.appr || "", v.status || "Submitted"],
  },
  proc_purchase_orders: {
    title: "purchase orders", section: "proc_purchase_orders", arr: () => DATA.finProc.pos,
    targets: [{ k: "ref", label: "PO ref" }, { k: "date", label: "Date" }, { k: "supplier", label: "Supplier" },
      { k: "desc", label: "Description", required: true }, { k: "amount", label: "Amount" }, { k: "req", label: "Requisition ref" }, { k: "status", label: "Status" }],
    make: (v) => [v.ref || "", v.date || "", v.supplier || "", v.desc, parseFloat((v.amount || "").replace(/[^\d.-]/g, "")) || 0, v.req || "", v.status || "Open"],
  },
  fin_payments: {
    title: "payments", section: "fin_payments", arr: () => DATA.finProc.payments,
    targets: [{ k: "date", label: "Date" }, { k: "payee", label: "Payee", required: true }, { k: "desc", label: "Description" },
      { k: "amount", label: "Amount" }, { k: "method", label: "Method" }, { k: "po", label: "PO ref" }, { k: "bankref", label: "Bank ref" }, { k: "status", label: "Status" }],
    make: (v) => [v.date || "", v.payee, v.desc || "", parseFloat((v.amount || "").replace(/[^\d.-]/g, "")) || 0, v.method || "EFT", v.po || "", v.bankref || "", v.status || "Pending"],
  },
  infrastructure: {
    title: "infrastructure", section: "infrastructure", arr: () => DATA.assets.infrastructure,
    targets: [{ k: "name", label: "Asset", required: true }, { k: "itype", label: "Type" }, { k: "loc", label: "Location" },
      { k: "year", label: "Year installed" }, { k: "value", label: "Value" }, { k: "cond", label: "Condition" }, { k: "status", label: "Status" }],
    make: (v) => [v.name, INFRA_TYPES.includes(v.itype) ? v.itype : "Other", v.loc || "", parseFloat(v.year) || 0,
      parseFloat((v.value || "").replace(/[^\d.-]/g, "")) || 0, CONDITIONS.includes(v.cond) ? v.cond : "Fair", v.status || "In use", ""],
  },
  asset_maintenance: {
    title: "maintenance tasks", section: "asset_maintenance", arr: () => DATA.assets.maintenance,
    targets: [{ k: "asset", label: "Asset", required: true }, { k: "kind", label: "Kind" }, { k: "task", label: "Task", required: true },
      { k: "sched", label: "Scheduled date" }, { k: "done", label: "Completed date" }, { k: "cost", label: "Cost" }, { k: "resp", label: "Responsible" }, { k: "status", label: "Status" }],
    make: (v) => [v.asset, v.kind || "Infrastructure", v.task, v.sched || "", v.done || "",
      parseFloat((v.cost || "").replace(/[^\d.-]/g, "")) || 0, v.resp || "", MAINT_STATUSES.includes(v.status) ? v.status : "Scheduled", ""],
  },
  prod_enterprises: {
    title: "production enterprises", section: "prod_enterprises", arr: () => DATA.productivity.enterprises,
    targets: [{ k: "etype", label: "Type (Crop/Orchard/Timber/Livestock)" }, { k: "name", label: "Name", required: true }, { k: "portion", label: "Portion" },
      { k: "area", label: "Area (ha)" }, { k: "units", label: "Scale" }, { k: "manager", label: "Manager" }, { k: "status", label: "Status" }],
    make: (v) => [["Crop", "Orchard", "Timber", "Livestock", "Other"].includes(v.etype) ? v.etype : "Crop", v.name, v.portion || "",
      parseFloat(v.area) || 0, v.units || "", v.manager || "", ENTERPRISE_STATUSES.includes(v.status) ? v.status : "Active", ""],
  },
  prod_water: {
    title: "water sources", section: "prod_water", arr: () => DATA.productivity.water,
    targets: [{ k: "name", label: "Source", required: true }, { k: "source", label: "Type" }, { k: "alloc", label: "Allocation (m³/yr)" },
      { k: "usage", label: "Used (m³)" }, { k: "lic", label: "Licence ref" }, { k: "status", label: "Status" }],
    make: (v) => [v.name, WATER_SOURCES.includes(v.source) ? v.source : "Borehole", parseFloat((v.alloc || "").replace(/[^\d.-]/g, "")) || 0,
      parseFloat((v.usage || "").replace(/[^\d.-]/g, "")) || 0, v.lic || "", v.status || "Active", ""],
  },
  prod_records: {
    title: "production records", section: "prod_records", arr: () => DATA.productivity.records,
    targets: [{ k: "rtype", label: "Type (Labour/Inputs/Harvest/Sales)" }, { k: "ent", label: "Enterprise" }, { k: "period", label: "Period" },
      { k: "desc", label: "Description", required: true }, { k: "qty", label: "Quantity" }, { k: "unit", label: "Unit" }, { k: "amount", label: "Amount" }],
    make: (v) => [["Labour", "Inputs", "Harvest", "Sales"].includes(v.rtype) ? v.rtype : "Inputs", v.ent || "", v.period || "", v.desc,
      parseFloat(v.qty) || 0, v.unit || "", parseFloat((v.amount || "").replace(/[^\d.-]/g, "")) || 0],
  },
  markets: {
    title: "markets", section: "markets", arr: () => DATA.commercial.markets,
    targets: [{ k: "commodity", label: "Commodity", required: true }, { k: "buyer", label: "Buyer" }, { k: "channel", label: "Channel" },
      { k: "volume", label: "Volume" }, { k: "price", label: "Price basis" }, { k: "agreement", label: "Agreement" }, { k: "status", label: "Status" }],
    make: (v) => [v.commodity, v.buyer || "", v.channel || "Contract", v.volume || "", v.price || "",
      ["None", "Verbal", "MOU", "Signed offtake"].includes(v.agreement) ? v.agreement : "None", v.status || "Exploring", ""],
  },
  partnerships: {
    title: "partnerships", section: "partnerships", arr: () => DATA.commercial.partnerships,
    targets: [{ k: "partner", label: "Partner", required: true }, { k: "ptype", label: "Type" }, { k: "purpose", label: "Purpose" },
      { k: "start", label: "Start date" }, { k: "end", label: "End date" }, { k: "status", label: "Status" }],
    make: (v) => [v.partner, ["Funder", "Technical", "Market", "Government", "NGO", "Other"].includes(v.ptype) ? v.ptype : "Technical",
      v.purpose || "", v.start || "", v.end || "", v.status || "Active", ""],
  },
  revenue_streams: {
    title: "revenue streams", section: "revenue_streams", arr: () => DATA.commercial.revenue,
    targets: [{ k: "stream", label: "Stream", required: true }, { k: "source", label: "Source" }, { k: "amount", label: "Annual amount" },
      { k: "recurring", label: "Recurring (Yes/No)" }, { k: "status", label: "Status" }],
    make: (v) => [v.stream, ["Lease", "Enterprise sales", "Grant", "Services", "Other"].includes(v.source) ? v.source : "Enterprise sales",
      parseFloat((v.amount || "").replace(/[^\d.-]/g, "")) || 0, !/^n/i.test(v.recurring || "y"), v.status || "Active", ""],
  },
  admin_correspondence: {
    title: "correspondence", section: "admin_correspondence", arr: () => DATA.admin.correspondence,
    targets: [{ k: "ref", label: "Ref" }, { k: "dir", label: "Direction" }, { k: "date", label: "Date" }, { k: "party", label: "Party" },
      { k: "subject", label: "Subject", required: true }, { k: "channel", label: "Channel" }, { k: "due", label: "Response due" }, { k: "owner", label: "Owner" }, { k: "status", label: "Status" }],
    make: (v) => [v.ref || "", /^o/i.test(v.dir || "") ? "Outgoing" : "Incoming", v.date || "", v.party || "", v.subject,
      v.channel || "Email", v.due || "", v.owner || "", CORR_STATUSES.includes(v.status) ? v.status : "Open"],
  },
  admin_doa: {
    title: "delegation of authority", section: "admin_doa", arr: () => DATA.admin.doa,
    targets: [{ k: "fn", label: "Function", required: true }, { k: "cat", label: "Category" }, { k: "thr", label: "Threshold" },
      { k: "app", label: "Approver" }, { k: "sec", label: "Secondary approver" }, { k: "ref", label: "Reference" }],
    make: (v) => [v.fn, v.cat || "Finance", v.thr || "", v.app || "", v.sec || "", v.ref || ""],
  },
  admin_policies: {
    title: "policies & SOPs", section: "admin_policies", arr: () => DATA.admin.policies,
    targets: [{ k: "title", label: "Title", required: true }, { k: "cat", label: "Category" }, { k: "ver", label: "Version" },
      { k: "adopted", label: "Adopted on" }, { k: "review", label: "Review due" }, { k: "owner", label: "Owner" }, { k: "status", label: "Status" }],
    make: (v) => [v.title, v.cat || "", v.ver || "", v.adopted || "", v.review || "", v.owner || "", POLICY_STATUSES.includes(v.status) ? v.status : "Draft"],
  },
  admin_records: {
    title: "records index", section: "admin_records", arr: () => DATA.admin.records,
    targets: [{ k: "series", label: "Record series", required: true }, { k: "desc", label: "Contents" }, { k: "medium", label: "Medium" },
      { k: "loc", label: "Location" }, { k: "cust", label: "Custodian" }, { k: "ret", label: "Retention" }, { k: "status", label: "Status" }],
    make: (v) => [v.series, v.desc || "", MEDIA.includes(v.medium) ? v.medium : "Digital", v.loc || "", v.cust || "", v.ret || "",
      RECORD_STATUSES.includes(v.status) ? v.status : "Current"],
  },
  hr_staff: {
    title: "staff", section: "hr_staff", arr: () => DATA.hr.staff,
    targets: [{ k: "ref", label: "Ref" }, { k: "name", label: "Full name", required: true }, { k: "pos", label: "Position" },
      { k: "type", label: "Employment type" }, { k: "start", label: "Start date" }, { k: "reports", label: "Reports to" }, { k: "band", label: "Salary band" }, { k: "status", label: "Status" }],
    make: (v) => [v.ref || "", v.name, v.pos || "", EMP_TYPES.includes(v.type) ? v.type : "Permanent", v.start || "", v.reports || "", v.band || "",
      STAFF_STATUSES.includes(v.status) ? v.status : "Active"],
  },
  hr_positions: {
    title: "positions", section: "hr_positions", arr: () => DATA.hr.positions,
    targets: [{ k: "title", label: "Position", required: true }, { k: "dept", label: "Department" }, { k: "reports", label: "Reports to" },
      { k: "inc", label: "Incumbent" }, { k: "hc", label: "Heads" }, { k: "status", label: "Status" }],
    make: (v) => [v.title, v.dept || "", v.reports || "", v.inc || "", parseFloat(v.hc) || 1, POS_STATUSES.includes(v.status) ? v.status : "Vacant"],
  },
  hr_payroll: {
    title: "payroll", section: "hr_payroll", arr: () => DATA.hr.payroll,
    targets: [{ k: "period", label: "Period", required: true }, { k: "hc", label: "Headcount" }, { k: "gross", label: "Gross" },
      { k: "ded", label: "Deductions" }, { k: "net", label: "Net" }, { k: "paye", label: "PAYE ref" }, { k: "uif", label: "UIF ref" }, { k: "status", label: "Status" }],
    make: (v) => [v.period, parseFloat(v.hc) || 0, parseFloat((v.gross || "").replace(/[^\d.-]/g, "")) || 0,
      parseFloat((v.ded || "").replace(/[^\d.-]/g, "")) || 0, parseFloat((v.net || "").replace(/[^\d.-]/g, "")) || 0,
      v.paye || "", v.uif || "", PAYROLL_STATUSES.includes(v.status) ? v.status : "Draft"],
  },
  masterfile: {
    title: "master-file sections", section: "masterfile", arr: () => DATA.masterFile,
    targets: [{ k: "no", label: "Section no." }, { k: "name", label: "Name", required: true },
      { k: "count", label: "Document count" }, { k: "pct", label: "Completeness %" }],
    make: (v) => [v.no || "", v.name, v.count || "", Math.max(0, Math.min(100, parseFloat(v.pct) || 0))],
  },
  land: {
    title: "land portions", section: "land", arr: () => DATA.assets.land,
    targets: [{ k: "portion", label: "Portion", required: true }, { k: "use", label: "Primary use" },
      { k: "ha", label: "Extent (ha)" }, { k: "lease", label: "Lease / tenure" }, { k: "status", label: "Status" }],
    make: (v) => [v.portion, v.use || "", parseFloat(v.ha) || 0, v.lease || "", v.status || "Active"],
  },
  leases: {
    title: "land leases", section: "leases", arr: () => DATA.assets.leases,
    targets: [{ k: "party", label: "Lessee / party", required: true }, { k: "portion", label: "Land / portion" },
      { k: "use", label: "Land use" }, { k: "ha", label: "Area (ha)" }, { k: "start", label: "Start date" },
      { k: "end", label: "End date" }, { k: "rental", label: "Annual rental" }, { k: "status", label: "Status" }],
    make: (v) => [v.party, v.portion || "", v.use || "", parseFloat(v.ha) || 0, v.start || "", v.end || "",
      parseFloat((v.rental || "").replace(/[^\d.-]/g, "")) || 0, v.status || "Active"],
  },
  allocations: {
    title: "beneficiary land allocations", section: "allocations", arr: () => DATA.assets.allocations,
    targets: [{ k: "beneficiary", label: "Beneficiary / household", required: true }, { k: "portion", label: "Land / portion" },
      { k: "purpose", label: "Purpose" }, { k: "ha", label: "Area (ha)" }, { k: "date", label: "Allocated on" },
      { k: "ref", label: "Agreement ref." }, { k: "status", label: "Status" }],
    make: (v) => [v.beneficiary, v.portion || "", v.purpose || "", parseFloat(v.ha) || 0, v.date || "", v.ref || "", v.status || "Active"],
  },
  movable: {
    title: "assets", section: "movable", arr: () => DATA.assets.movable,
    targets: [{ k: "cls", label: "Item / description", required: true }, { k: "cat", label: "Category" }, { k: "no", label: "Asset no. / tag" },
      { k: "make", label: "Make / brand" }, { k: "model", label: "Model" }, { k: "serial", label: "Serial no." }, { k: "count", label: "Quantity" },
      { k: "loc", label: "Location" }, { k: "cust", label: "Custodian" }, { k: "bought", label: "Purchase date" }, { k: "cost", label: "Cost (R)" },
      { k: "supplier", label: "Supplier / invoice" }, { k: "warranty", label: "Warranty until" }, { k: "cond", label: "Condition" },
      { k: "status", label: "Status" }, { k: "notes", label: "Notes" }],
    make: (v) => [v.cls, v.count === "" || v.count == null ? 1 : Math.round(parseFloat(v.count)) || 0, v.cond || "", v.cat || "", v.no || "",
      v.make || "", v.model || "", (v.serial || "").trim(), v.loc || "", v.cust || "", v.bought || "",
      v.cost ? parseFloat(String(v.cost).replace(/[^\d.-]/g, "")) || 0 : "", v.supplier || "", v.warranty || "", v.status || "In use", v.notes || ""],
  },
  permits: {
    title: "permits", section: "permits", arr: () => DATA.assets.permits,
    targets: [{ k: "name", label: "Permit / license", required: true }, { k: "valid", label: "Valid until" }, { k: "status", label: "Status" },
      { k: "commodity", label: "Commodity" }, { k: "applicantName", label: "Applicant name" }, { k: "applicantEmail", label: "Applicant e-mail" },
      { k: "siteRef", label: "Site / portion" }, { k: "species", label: "Species" }, { k: "quantity", label: "Quantity" }, { k: "purpose", label: "Purpose" }],
    make: (v) => [v.name, v.valid || "", v.status || "Valid", v.commodity || "Other", v.applicantName || "", v.applicantEmail || "",
      v.siteRef || "", v.species || "", v.quantity || "", v.purpose || "", "Not Started", "", "", ""],
  },
  categories: {
    title: "budget categories", section: "categories", arr: () => DATA.finance.categories,
    targets: [{ k: "name", label: "Category", required: true }, { k: "budget", label: "Annual budget" }, { k: "actual", label: "YTD actual" }],
    make: (v) => [v.name, parseFloat((v.budget || "").replace(/[^\d.-]/g, "")) || 0, parseFloat((v.actual || "").replace(/[^\d.-]/g, "")) || 0],
  },
  projects: {
    title: "projects", section: "projects", arr: () => DATA.projects,
    targets: [{ k: "name", label: "Project", required: true }, { k: "stage", label: "Stage" },
      { k: "budget", label: "Budget" }, { k: "spent", label: "Spent" }, { k: "pct", label: "Progress %" }, { k: "status", label: "Status" }],
    make: (v) => [v.name, v.stage || "Concept", parseFloat((v.budget || "").replace(/[^\d.-]/g, "")) || 0,
      parseFloat((v.spent || "").replace(/[^\d.-]/g, "")) || 0,
      Math.max(0, Math.min(100, parseFloat(v.pct) || 0)), v.status || "Not Started"],
  },
};

/* listEditor configs for the Governance Centre registers */
const GOV_EDITORS = {
  committees: () => ({
    title: "Standing committees", arr: DATA.governance.committees, section: "gov_committees",
    rowLabel: (r) => `${r[0] || "—"} — ${r[5]}`,
    blank: () => ["", "", "", 0, "Monthly", "Active"],
    fields: (r) => [
      { key: "name", label: "Committee name", type: "text", value: r[0], required: true },
      { key: "mandate", label: "Mandate", type: "textarea", value: r[1] },
      { key: "chair", label: "Chair", type: "text", value: r[2] },
      { key: "members", label: "Member count", type: "number", value: r[3], min: 0 },
      { key: "cadence", label: "Meeting cadence", type: "text", value: r[4] },
      { key: "status", label: "Status", type: "select", options: ["Active", "Forming", "Dormant", "Disbanded"], value: r[5] },
    ],
    write: (r, o) => { r[0] = o.name; r[1] = o.mandate; r[2] = o.chair; r[3] = parseFloat(o.members) || 0; r[4] = o.cadence; r[5] = o.status; },
  }),
  resolutions: () => ({
    title: "Resolutions", arr: DATA.governance.resolutions, section: "gov_resolutions",
    rowLabel: (r) => `${r[0] || "(no ref)"} — ${(r[3] || "").slice(0, 50)}`,
    blank: () => ["", new Date().toISOString().slice(0, 10), "", "", "", "", "Open"],
    fields: (r) => [
      { key: "ref", label: "Reference", type: "text", value: r[0] },
      { key: "date", label: "Date", type: "date", value: r[1] },
      { key: "meeting", label: "Meeting", type: "text", value: r[2] },
      { key: "decision", label: "Decision", type: "textarea", value: r[3], required: true },
      { key: "responsible", label: "Responsible", type: "text", value: r[4] },
      { key: "due", label: "Due date", type: "date", value: r[5] },
      { key: "status", label: "Status", type: "select", options: ["Open", "In Progress", "Adopted", "Implemented", "Closed", "Lapsed"], value: r[6] },
    ],
    write: (r, o) => { r[0] = o.ref; r[1] = o.date; r[2] = o.meeting; r[3] = o.decision; r[4] = o.responsible; r[5] = o.due; r[6] = o.status; },
  }),
  meetings: () => ({
    title: "Meetings", arr: DATA.governance.meetings, section: "gov_meetings",
    rowLabel: (r) => `${r[0]} — ${r[1] || "?"}`,
    blank: () => ["EXCO", new Date().toISOString().slice(0, 10), "", "Quorate", 0, "Pending", ""],
    fields: (r) => [
      { key: "kind", label: "Type", type: "select", options: ["EXCO", "Committee", "AGM", "SGM", "Special"], value: r[0] },
      { key: "date", label: "Date", type: "date", value: r[1] },
      { key: "venue", label: "Venue", type: "text", value: r[2] },
      { key: "quorum", label: "Quorum", type: "select", options: ["Quorate", "Inquorate", "N/A"], value: r[3] || "Quorate" },
      { key: "attendance", label: "Attendance", type: "number", value: r[4], min: 0 },
      { key: "minutes", label: "Minutes status", type: "select", options: ["Pending", "Draft", "Adopted"], value: r[5] },
      { key: "notes", label: "Notes", type: "textarea", value: r[6] },
    ],
    write: (r, o) => { r[0] = o.kind; r[1] = o.date; r[2] = o.venue; r[3] = o.quorum; r[4] = parseFloat(o.attendance) || 0; r[5] = o.minutes; r[6] = o.notes; },
  }),
  coi: () => ({
    title: "Conflict-of-interest declarations", arr: DATA.governance.coi, section: "gov_coi",
    rowLabel: (r) => `${r[0] || "—"} — ${r[5]}`,
    blank: () => ["", "", "", "", new Date().toISOString().slice(0, 10), "Declared"],
    fields: (r) => [
      { key: "member", label: "Member", type: "text", value: r[0], required: true },
      { key: "position", label: "Position", type: "text", value: r[1] },
      { key: "interest", label: "Interest / entity", type: "text", value: r[2] },
      { key: "nature", label: "Nature of the interest", type: "textarea", value: r[3] },
      { key: "declared", label: "Declared on", type: "date", value: r[4] },
      { key: "status", label: "Status", type: "select", options: ["Declared", "Managed", "Recused", "Outstanding", "Closed"], value: r[5] },
    ],
    write: (r, o) => { r[0] = o.member; r[1] = o.position; r[2] = o.interest; r[3] = o.nature; r[4] = o.declared; r[5] = o.status; },
  }),
  calendar: () => ({
    title: "Governance calendar", arr: DATA.governance.calendar, section: "gov_calendar",
    rowLabel: (r) => `${r[0] || "—"} — ${r[2] || "no date"}`,
    blank: () => ["", "Statutory", "", "Annual", "", "Upcoming"],
    fields: (r) => [
      { key: "item", label: "Item", type: "text", value: r[0], required: true },
      { key: "category", label: "Category", type: "select", options: ["Statutory", "Reporting", "Meeting", "Internal"], value: r[1] },
      { key: "due", label: "Due date", type: "date", value: r[2] },
      { key: "recurrence", label: "Recurrence", type: "text", value: r[3] },
      { key: "responsible", label: "Responsible", type: "text", value: r[4] },
      { key: "status", label: "Status", type: "select", options: ["Upcoming", "In Progress", "Done", "Overdue"], value: r[5] },
    ],
    write: (r, o) => { r[0] = o.item; r[1] = o.category; r[2] = o.due; r[3] = o.recurrence; r[4] = o.responsible; r[5] = o.status; },
  }),
};

/* listEditor configs for the Beneficiary Centre registers */
const BENE_EDITORS = {
  register: () => ({
    title: "Master Beneficiary Register", arr: DATA.beneficiaryCentre.register, section: "beneficiaries",
    rowLabel: (r) => `${r[0] || "(no ref)"} — ${r[1]} · ${r[9]}`,
    blank: () => ["", "", "Female", "", "", "", "", new Date().toISOString().slice(0, 10), "Active", "Pending", "", ""],
    fields: (r) => [
      { key: "ref", label: "Register / member no. — allocated automatically when you save, from the ODI / household and family position below (e.g. MCPA-004-D2-8); changing either gives a new number", type: "text", value: r[0] },
      { key: "name", label: "Full name", type: "text", value: r[1], required: true },
      { key: "gender", label: "Gender", type: "select", options: ["Female", "Male", "Other", "Unspecified"], value: r[2] || "Female" },
      { key: "dob", label: "Date of birth (drives birthday reminders)", type: "date", value: r[3] },
      { key: "idm", label: "ID (auto-masked — only the last 4 digits are kept; a full 13-digit ID also fills an empty birth date)", type: "text", value: r[4] },
      { key: "hh", label: "ODI / household — linked to the ODI register (Beneficiaries → Households)", type: "select", ...(() => { const c = hhChoices(r[5]); return { options: c.options, value: c.current }; })() },
      { key: "role", label: "Family position (filled automatically if the name matches the household)", type: "select", options: HOUSEHOLD_ROLES, value: r[11] || "" },
      { key: "contact", label: "Contact", type: "text", value: r[6] },
      { key: "marital", label: "Marital status", type: "select", options: MARITAL_STATUSES, value: r[15] || "" },
      { key: "address", label: "Address", type: "text", value: r[16] },
      { key: "joined", label: "Joined on", type: "date", value: r[7] },
      { key: "status", label: "Status", type: "select", options: BENE_STATUSES, value: r[8] },
      { key: "verif", label: "Verification", type: "select", options: VERIF_STATUSES, value: r[9] },
      { key: "parent", label: "Parent in the family tree (lineage) — leave blank to place under the ODI", type: "select", options: parentOptions(r).options, value: parentOptions(r).current },
      { key: "notes", label: "Notes", type: "textarea", value: r[10] },
      { key: "wishes", label: "WhatsApp messages from the CPA (birthday wishes and announcements)", type: "select", options: ["Allowed", "Do not message (member declined)"], value: r[13] === true ? "Do not message (member declined)" : "Allowed" },
    ],
    write: (r, o) => {
      r[14] = refFromHhLabel(o.hh) === (r[5] || "") ? refFromParentLabel(o.parent, r) : "";   // lineage — resolved against the household as it was opened; moving household resets it
      r[0] = o.ref; r[1] = o.name; r[2] = o.gender; r[3] = o.dob || dobFromSaId(o.idm); r[4] = maskId(o.idm); r[5] = refFromHhLabel(o.hh);
      r[13] = /^Do not/.test(o.wishes || "");
      r[6] = o.contact; r[7] = o.joined; r[8] = o.status; r[9] = o.verif; r[10] = o.notes;
      r[11] = o.role || inferHouseholdRole(householdOf(r[5]), o.name);
      r[15] = o.marital || ""; r[16] = o.address || "";
    },
  }),
  households: () => ({
    title: "Household records", arr: DATA.beneficiaryCentre.households, section: "households",
    rowLabel: (r) => `${r[0] || "(no ref)"} — ${r[2] || r[1] || "Household"}`,
    blank: () => [nextHouseholdRef(), "", "", "", "", "", "", "", "", "", "", "", "Active", true,
      "", "", "", "Pending", "", "", "", "", false, "",
      "", "", "", "", "", ""],
    fields: (r) => [
      { key: "famrep", label: "Household Head Name", type: "text", value: r[1] },
      { key: "headId", label: "Household Head ID Number (auto-masked — only the last 4 digits are kept)", type: "text", value: r[14] },
      { key: "headPhone", label: "Household Head Phone", type: "text", value: r[15] },
      { key: "headAddress", label: "Household Head Address", type: "textarea", value: r[16] },
      { key: "odi", label: "ODI", type: "text", value: r[2], required: true },
      { key: "odiId", label: "ID no. of ODI (auto-masked — only the last 4 digits are kept)", type: "text", value: r[3] },
      { key: "d1", label: "1st Descendant", type: "text", value: r[4] },
      { key: "d1id", label: "ID: 1st Descendant (auto-masked — only the last 4 digits are kept)", type: "text", value: r[5] },
      { key: "d2", label: "2nd Descendant", type: "text", value: r[6] },
      { key: "d2id", label: "ID 2nd Descendant (auto-masked — only the last 4 digits are kept)", type: "text", value: r[7] },
      { key: "d3", label: "3rd Descendants", type: "text", value: r[8] },
      { key: "d3id", label: "ID 3rd Descendant (auto-masked — only the last 4 digits are kept)", type: "text", value: r[9] },
      { key: "d4", label: "4th Descendants", type: "text", value: r[10] },
      { key: "d4id", label: "ID 4th Descendants (auto-masked — only the last 4 digits are kept)", type: "text", value: r[11] },
      { key: "d5", label: "5th Descendant", type: "text", value: r[24] },
      { key: "d5id", label: "ID: 5th Descendant (auto-masked — only the last 4 digits are kept)", type: "text", value: r[25] },
      { key: "d6", label: "6th Descendant", type: "text", value: r[26] },
      { key: "d6id", label: "ID: 6th Descendant (auto-masked — only the last 4 digits are kept)", type: "text", value: r[27] },
      { key: "d7", label: "7th Descendant", type: "text", value: r[28] },
      { key: "d7id", label: "ID: 7th Descendant (auto-masked — only the last 4 digits are kept)", type: "text", value: r[29] },
      { key: "resident", label: "Dwells on the farm / in the community", type: "select", options: ["Yes", "No"], value: r[13] === false ? "No" : "Yes" },
      { key: "status", label: "Status", type: "select", options: ["Active", "Relocated", "Dissolved"], value: r[12] },
      { key: "verification", label: "Verification Status — follows the members automatically (Verified once every active member is verified); set Disputed or Rejected here by hand", type: "select", options: VERIF_STATUSES, value: r[17] || "Pending" },
      { key: "dateRegistered", label: "Date Registered", type: "date", value: r[18] },
      { key: "lastReviewed", label: "Last Reviewed Date", type: "date", value: r[19] },
      { key: "landRef", label: "Land / Site Allocation Reference", type: "text", value: r[20] },
      { key: "benefitBasis", label: "Benefit Basis", type: "select", options: BENEFIT_BASIS_OPTIONS, value: r[21] || "" },
      { key: "disputeFlag", label: "Dispute Flag", type: "select", options: ["No", "Yes"], value: r[22] ? "Yes" : "No" },
      { key: "disputeRef", label: "Dispute Reference (see Duplicate / Conflict Cases)", type: "text", value: r[23] },
    ],
    write: (r, o) => {
      r[1] = o.famrep; r[2] = o.odi; r[3] = maskId(o.odiId);
      r[4] = o.d1; r[5] = maskId(o.d1id); r[6] = o.d2; r[7] = maskId(o.d2id);
      r[8] = o.d3; r[9] = maskId(o.d3id); r[10] = o.d4; r[11] = maskId(o.d4id);
      r[12] = o.status; r[13] = o.resident !== "No";
      r[14] = maskId(o.headId); r[15] = o.headPhone; r[16] = o.headAddress;
      r[17] = o.verification; r[18] = o.dateRegistered; r[19] = o.lastReviewed;
      r[20] = o.landRef; r[21] = o.benefitBasis; r[22] = o.disputeFlag === "Yes"; r[23] = o.disputeRef;
      r[24] = o.d5; r[25] = maskId(o.d5id); r[26] = o.d6; r[27] = maskId(o.d6id); r[28] = o.d7; r[29] = maskId(o.d7id);
    },
  }),
  succession: () => ({
    title: "Succession cases", arr: DATA.beneficiaryCentre.succession, section: "succession_cases",
    rowLabel: (r) => `${r[1]} → ${r[3] || "?"} (${r[6]})`,
    blank: () => ["", "", "", "", "", new Date().toISOString().slice(0, 10), "Lodged", ""],
    fields: (r) => [
      { key: "dref", label: "Deceased member ref.", type: "text", value: r[0] },
      { key: "dname", label: "Deceased name", type: "text", value: r[1], required: true },
      { key: "dod", label: "Date of death", type: "date", value: r[2] },
      { key: "succ", label: "Nominated successor", type: "text", value: r[3] },
      { key: "rel", label: "Relationship", type: "text", value: r[4] },
      { key: "lodged", label: "Lodged on", type: "date", value: r[5] },
      { key: "status", label: "Status", type: "select", options: ["Lodged", "Verifying", "Approved", "Rejected", "Registered"], value: r[6] },
      { key: "notes", label: "Notes", type: "textarea", value: r[7] },
    ],
    write: (r, o) => { r[0] = o.dref; r[1] = o.dname; r[2] = o.dod; r[3] = o.succ; r[4] = o.rel; r[5] = o.lodged; r[6] = o.status; r[7] = o.notes; },
  }),
  disputes: () => ({
    title: "Duplicate / conflict cases", arr: DATA.beneficiaryCentre.disputes, section: "beneficiary_disputes",
    rowLabel: (r) => `${r[0] || "(no ref)"} — ${r[1]} · ${r[5]}`,
    blank: () => ["", "Duplicate", "", "", new Date().toISOString().slice(0, 10), "Open", ""],
    fields: (r) => [
      { key: "ref", label: "Case ref.", type: "text", value: r[0] },
      { key: "dtype", label: "Type", type: "select", options: DISPUTE_TYPES, value: r[1] },
      { key: "parties", label: "Parties", type: "text", value: r[2] },
      { key: "desc", label: "Description", type: "textarea", value: r[3] },
      { key: "raised", label: "Raised on", type: "date", value: r[4] },
      { key: "status", label: "Status", type: "select", options: ["Open", "Mediation", "Escalated", "Resolved"], value: r[5] },
      { key: "res", label: "Resolution", type: "textarea", value: r[6] },
    ],
    write: (r, o) => { r[0] = o.ref; r[1] = o.dtype; r[2] = o.parties; r[3] = o.desc; r[4] = o.raised; r[5] = o.status; r[6] = o.res; },
  }),
  applications: () => ({
    title: "New applications", arr: (DATA.beneficiaryCentre.applications ||= []), section: "beneficiary_applications",
    rowLabel: (r) => `${r[0] || "(no ref)"} — ${r[1]} · ${r[12]}`,
    blank: () => [nextAppRef(), "", "", "", "", "", "", "", "", "", new Date().toISOString().slice(0, 10), [], "Received", "", "", ""],
    fields: (r) => [
      { key: "ref", label: "Application no.", type: "text", value: r[0] },
      { key: "family", label: "Family making the application (e.g. the Mabuza family)", type: "text", value: r[1], required: true },
      { key: "applicant", label: "Applicant — the person lodging it for the family", type: "text", value: r[2] },
      { key: "idm", label: "Applicant's ID (auto-masked — only the last 4 digits are kept)", type: "text", value: r[3] },
      { key: "contact", label: "Contact number", type: "text", value: r[4] },
      { key: "address", label: "Address", type: "text", value: r[5] },
      { key: "odi", label: "ODI they say they descend from", type: "text", value: r[6] },
      { key: "hh", label: "Existing ODI household they claim under (if any)", type: "select", ...(() => { const c = hhChoices(r[7]); return { options: c.options, value: c.current }; })() },
      { key: "rel", label: "Applicant's relationship to the ODI (e.g. grandson)", type: "text", value: r[8] },
      { key: "count", label: "Number of people the application covers", type: "number", value: r[9] },
      { key: "lodged", label: "Lodged on", type: "date", value: r[10] },
      { key: "evidence", label: "Evidence received (attach the documents with the paperclip in the list)", type: "checks", options: APP_EVIDENCE, value: r[11] },
      { key: "status", label: "Status", type: "select", options: APP_STATUSES, value: r[12] || "Received" },
      { key: "decided", label: "Decision date", type: "date", value: r[13] },
      { key: "dref", label: "Decided at (meeting / resolution no.)", type: "text", value: r[14] },
      { key: "notes", label: "Notes — findings, follow-ups, reasons for the decision", type: "textarea", value: r[15] },
    ],
    write: (r, o) => {
      r[0] = o.ref || nextAppRef(); r[1] = o.family; r[2] = o.applicant; r[3] = maskId(o.idm); r[4] = o.contact; r[5] = o.address;
      r[6] = o.odi; r[7] = refFromHhLabel(o.hh); r[8] = o.rel; r[9] = o.count; r[10] = o.lodged; r[11] = o.evidence || [];
      r[12] = o.status; r[13] = o.decided || (APP_CLOSED.includes(o.status) ? new Date().toISOString().slice(0, 10) : ""); r[14] = o.dref; r[15] = o.notes;
    },
  }),
};

/* listEditor configs for the Finance & Procurement registers */
const FIN_EDITORS = {
  transactions: () => ({
    title: "Transactions", arr: DATA.finProc.transactions, section: "fin_transactions",
    rowLabel: (r) => `${r[0] || "?"} — ${r[1]} · ${fmtR(r[4])}`,
    blank: () => [new Date().toISOString().slice(0, 10), "", "", "Expense", 0, "EFT", "", false],
    fields: (r) => [
      { key: "date", label: "Date", type: "date", value: r[0] },
      { key: "desc", label: "Description", type: "text", value: r[1], required: true },
      { key: "cat", label: "Budget category", type: "select", options: ["", ...DATA.finance.categories.map((c) => c[0])], value: r[2] },
      { key: "type", label: "Type", type: "select", options: TXN_TYPES, value: r[3] },
      { key: "amount", label: "Amount (R)", type: "number", value: r[4], min: 0 },
      { key: "method", label: "Method", type: "select", options: ["EFT", "Cash", "Card", "Cheque", "Debit order"], value: r[5] || "EFT" },
      { key: "ref", label: "Reference", type: "text", value: r[6] },
      { key: "rec", label: "Reconciled", type: "select", options: ["No", "Yes"], value: r[7] ? "Yes" : "No" },
    ],
    write: (r, o) => { r[0] = o.date; r[1] = o.desc; r[2] = o.cat; r[3] = o.type; r[4] = parseFloat(o.amount) || 0; r[5] = o.method; r[6] = o.ref; r[7] = o.rec === "Yes"; },
  }),
  bills: () => ({
    title: "Bills", arr: DATA.finProc.bills, section: "fin_bills",
    rowLabel: (r) => `${esc(r[1])} — ${r[2] || "?"} (${fmtR(billOutstanding(r))} outstanding)`,
    blank: () => ["", BILL_TYPES[0], "", "", new Date().toISOString().slice(0, 10), "", 0, 0, "Outstanding", ""],
    fields: (r) => [
      { key: "ref", label: "Bill / invoice ref. (optional)", type: "text", value: r[0] },
      { key: "billType", label: "Bill type", type: "select", options: BILL_TYPES, value: r[1] },
      { key: "provider", label: "Provider (e.g. the municipality's name)", type: "text", value: r[2], required: true },
      { key: "account", label: "Account number", type: "text", value: r[3] },
      { key: "billDate", label: "Bill date", type: "date", value: r[4] },
      { key: "dueDate", label: "Due date", type: "date", value: r[5] },
      { key: "amount", label: "Amount (R)", type: "number", value: r[6], min: 0 },
      { key: "paid", label: "Paid to date (R)", type: "number", value: r[7], min: 0 },
      { key: "status", label: "Status", type: "select", options: BILL_STATUSES, value: r[8] },
      { key: "notes", label: "Notes", type: "textarea", value: r[9] },
    ],
    write: (r, o) => {
      r[0] = o.ref; r[1] = o.billType; r[2] = o.provider; r[3] = o.account; r[4] = o.billDate; r[5] = o.dueDate;
      r[6] = parseFloat(o.amount) || 0; r[7] = parseFloat(o.paid) || 0; r[8] = o.status; r[9] = o.notes;
    },
  }),
  quotes: () => ({
    title: "Quotes", arr: DATA.finProc.quotes, section: "fin_quotes",
    rowLabel: (r) => `${r[2] || "?"} — ${fmtR(r[3])} (${r[0] || "no req ref"})`,
    blank: () => ["", "", "", 0, new Date().toISOString().slice(0, 10), false, ""],
    fields: (r) => [
      { key: "reqRef", label: "Requisition ref.", type: "text", value: r[0] },
      { key: "desc", label: "Description", type: "text", value: r[1], required: true },
      { key: "supplier", label: "Supplier", type: "text", value: r[2] },
      { key: "amount", label: "Amount (R)", type: "number", value: r[3], min: 0 },
      { key: "date", label: "Quote date", type: "date", value: r[4] },
      { key: "selected", label: "Selected", type: "select", options: ["No", "Yes"], value: r[5] ? "Yes" : "No" },
      { key: "notes", label: "Notes", type: "textarea", value: r[6] },
    ],
    write: (r, o) => { r[0] = o.reqRef; r[1] = o.desc; r[2] = o.supplier; r[3] = parseFloat(o.amount) || 0; r[4] = o.date; r[5] = o.selected === "Yes"; r[6] = o.notes; },
  }),
  contracts: () => ({
    title: "Contracts", arr: DATA.finProc.contracts, section: "fin_contracts",
    rowLabel: (r) => `${r[1]} — ${r[3] || "Contract"} (${r[8]})`,
    blank: () => ["", "", "", "", "", "", 0, "", "Active", ""],
    fields: (r) => [
      { key: "ref", label: "Contract ref. (optional)", type: "text", value: r[0] },
      { key: "party", label: "Party / supplier", type: "text", value: r[1], required: true },
      { key: "purpose", label: "Purpose", type: "textarea", value: r[2] },
      { key: "type", label: "Contract type", type: "text", value: r[3] },
      { key: "start", label: "Start date", type: "date", value: r[4] },
      { key: "end", label: "End date", type: "date", value: r[5] },
      { key: "value", label: "Value (R)", type: "number", value: r[6], min: 0 },
      { key: "renewal", label: "Renewal terms", type: "text", value: r[7] },
      { key: "status", label: "Status", type: "select", options: CONTRACT_STATUSES, value: r[8] },
      { key: "notes", label: "Notes", type: "textarea", value: r[9] },
    ],
    write: (r, o) => {
      r[0] = o.ref; r[1] = o.party; r[2] = o.purpose; r[3] = o.type; r[4] = o.start; r[5] = o.end;
      r[6] = parseFloat(o.value) || 0; r[7] = o.renewal; r[8] = o.status; r[9] = o.notes;
    },
  }),
  grn: () => ({
    title: "Goods/services received", arr: DATA.finProc.grn, section: "fin_grn",
    rowLabel: (r) => `${r[2]} — ${r[1] || "no PO ref"}`,
    blank: () => ["", "", "", new Date().toISOString().slice(0, 10), "", "Good", "", "Received", ""],
    fields: (r) => [
      { key: "ref", label: "GRN ref. (optional)", type: "text", value: r[0] },
      { key: "poRef", label: "Purchase order ref.", type: "text", value: r[1] },
      { key: "desc", label: "Description", type: "text", value: r[2], required: true },
      { key: "date", label: "Received date", type: "date", value: r[3] },
      { key: "by", label: "Received by", type: "text", value: r[4] },
      { key: "condition", label: "Condition", type: "select", options: CONDITIONS, value: r[5] },
      { key: "discrepancy", label: "Discrepancy (if any)", type: "textarea", value: r[6] },
      { key: "status", label: "Status", type: "select", options: GRN_STATUSES, value: r[7] },
      { key: "notes", label: "Notes", type: "textarea", value: r[8] },
    ],
    write: (r, o) => {
      r[0] = o.ref; r[1] = o.poRef; r[2] = o.desc; r[3] = o.date; r[4] = o.by;
      r[5] = o.condition; r[6] = o.discrepancy; r[7] = o.status; r[8] = o.notes;
    },
  }),
  afs: () => ({
    title: "Annual financial statements", arr: DATA.finProc.afs, section: "fin_afs",
    rowLabel: (r) => `FY ${r[0]} — ${r[1]}`,
    blank: () => [String(new Date().getFullYear()), "Draft", "", "", "", "", ""],
    fields: (r) => [
      { key: "year", label: "Financial year (e.g. 2025/26)", type: "text", value: r[0], required: true },
      { key: "status", label: "Status", type: "select", options: AFS_STATUSES, value: r[1] },
      { key: "auditor", label: "Auditor", type: "text", value: r[2] },
      { key: "approved", label: "Approved by members on", type: "date", value: r[3] },
      { key: "dalrrd", label: "Filed with DALRRD on", type: "date", value: r[4] },
      { key: "cipc", label: "Filed with CIPC on", type: "date", value: r[5] },
      { key: "notes", label: "Notes", type: "textarea", value: r[6] },
    ],
    write: (r, o) => { r[0] = o.year; r[1] = o.status; r[2] = o.auditor; r[3] = o.approved; r[4] = o.dalrrd; r[5] = o.cipc; r[6] = o.notes; },
  }),
  memberPay: () => ({
    title: "Members' remuneration", arr: DATA.finProc.memberPay, section: "fin_member_pay",
    rowLabel: (r) => `${r[0]} — ${fmtR(r[3])} (${r[4] || "?"})`,
    blank: () => ["", "", MEMBER_PAY_TYPES[0], 0, "", "", false, ""],
    fields: (r) => [
      { key: "name", label: "Member name", type: "text", value: r[0], required: true },
      { key: "role", label: "Role", type: "text", value: r[1] },
      { key: "type", label: "Payment type", type: "select", options: MEMBER_PAY_TYPES, value: r[2] },
      { key: "amount", label: "Amount (R)", type: "number", value: r[3], min: 0 },
      { key: "period", label: "Period (e.g. 2026 Q2)", type: "text", value: r[4] },
      { key: "resolution", label: "Resolution ref. (see Governance → Resolutions)", type: "text", value: r[5] },
      { key: "disclosed", label: "Disclosed at AGM", type: "select", options: ["No", "Yes"], value: r[6] ? "Yes" : "No" },
      { key: "notes", label: "Notes", type: "textarea", value: r[7] },
    ],
    write: (r, o) => {
      r[0] = o.name; r[1] = o.role; r[2] = o.type; r[3] = parseFloat(o.amount) || 0;
      r[4] = o.period; r[5] = o.resolution; r[6] = o.disclosed === "Yes"; r[7] = o.notes;
    },
  }),
  bankRecon: () => ({
    title: "Bank reconciliations", arr: DATA.finProc.bankRecon, section: "fin_bank_recon",
    rowLabel: (r) => `${r[0]} — ${r[5]}`,
    blank: () => ["", 0, 0, "", "", "Draft", ""],
    fields: (r) => [
      { key: "period", label: "Period (e.g. March 2026)", type: "text", value: r[0], required: true },
      { key: "bank", label: "Bank statement balance (R)", type: "number", value: r[1] },
      { key: "book", label: "Book (ledger) balance (R)", type: "number", value: r[2] },
      { key: "prepared", label: "Prepared by", type: "text", value: r[3] },
      { key: "reviewed", label: "Reviewed by", type: "text", value: r[4] },
      { key: "status", label: "Status", type: "select", options: BANKRECON_STATUSES, value: r[5] },
      { key: "notes", label: "Reconciling items / notes", type: "textarea", value: r[6] },
    ],
    write: (r, o) => { r[0] = o.period; r[1] = parseFloat(o.bank) || 0; r[2] = parseFloat(o.book) || 0; r[3] = o.prepared; r[4] = o.reviewed; r[5] = o.status; r[6] = o.notes; },
  }),
  close: () => ({
    title: "Month-end close", arr: DATA.finProc.close, section: "fin_close",
    rowLabel: (r) => `${r[0]} — ${closeCompletionPct(r)}% complete`,
    blank: () => ["", false, false, false, false, "", "", ""],
    fields: (r) => [
      { key: "period", label: "Period (e.g. March 2026)", type: "text", value: r[0], required: true },
      { key: "journals", label: "Journals posted", type: "select", options: ["No", "Yes"], value: r[1] ? "Yes" : "No" },
      { key: "accruals", label: "Accruals done", type: "select", options: ["No", "Yes"], value: r[2] ? "Yes" : "No" },
      { key: "bankRec", label: "Bank reconciliation done", type: "select", options: ["No", "Yes"], value: r[3] ? "Yes" : "No" },
      { key: "reports", label: "Reports issued", type: "select", options: ["No", "Yes"], value: r[4] ? "Yes" : "No" },
      { key: "signedBy", label: "Signed off by", type: "text", value: r[5] },
      { key: "signedDate", label: "Sign-off date", type: "date", value: r[6] },
      { key: "notes", label: "Notes", type: "textarea", value: r[7] },
    ],
    write: (r, o) => {
      r[0] = o.period; r[1] = o.journals === "Yes"; r[2] = o.accruals === "Yes"; r[3] = o.bankRec === "Yes"; r[4] = o.reports === "Yes";
      r[5] = o.signedBy; r[6] = o.signedDate; r[7] = o.notes;
    },
  }),
  suppliers: () => ({
    title: "Suppliers", arr: DATA.finProc.suppliers, section: "proc_suppliers",
    rowLabel: (r) => `${r[0]} — ${r[6]}`,
    blank: () => ["", "", "", "", "None", "", "Active"],
    fields: (r) => [
      { key: "name", label: "Supplier name", type: "text", value: r[0], required: true },
      { key: "cat", label: "Category", type: "text", value: r[1] },
      { key: "contact", label: "Contact", type: "text", value: r[2] },
      { key: "reg", label: "Company reg. no.", type: "text", value: r[3] },
      { key: "tax", label: "Tax clearance", type: "select", options: TAX_STATES, value: r[4] },
      { key: "bee", label: "B-BBEE level", type: "text", value: r[5] },
      { key: "status", label: "Status", type: "select", options: SUPP_STATUSES, value: r[6] },
    ],
    write: (r, o) => { r[0] = o.name; r[1] = o.cat; r[2] = o.contact; r[3] = o.reg; r[4] = o.tax; r[5] = o.bee; r[6] = o.status; },
  }),
  requisitions: () => ({
    title: "Purchase requisitions", arr: DATA.finProc.requisitions, section: "proc_requisitions",
    rowLabel: (r) => `${r[0] || "(no ref)"} — ${r[2]} · ${r[7]}`,
    blank: () => ["", new Date().toISOString().slice(0, 10), "", "", 0, "", "", "Submitted"],
    fields: (r) => [
      { key: "ref", label: "Reference", type: "text", value: r[0] },
      { key: "date", label: "Date", type: "date", value: r[1] },
      { key: "desc", label: "Description", type: "text", value: r[2], required: true },
      { key: "cat", label: "Budget category", type: "select", options: ["", ...DATA.finance.categories.map((c) => c[0])], value: r[3] },
      { key: "amount", label: "Amount (R)", type: "number", value: r[4], min: 0 },
      { key: "by", label: "Requested by", type: "text", value: r[5] },
      { key: "appr", label: "Approved by", type: "text", value: r[6] },
      { key: "status", label: "Status", type: "select", options: REQ_STATUSES, value: r[7] },
    ],
    write: (r, o) => { r[0] = o.ref; r[1] = o.date; r[2] = o.desc; r[3] = o.cat; r[4] = parseFloat(o.amount) || 0; r[5] = o.by; r[6] = o.appr; r[7] = o.status; },
  }),
  pos: () => ({
    title: "Purchase orders", arr: DATA.finProc.pos, section: "proc_purchase_orders",
    rowLabel: (r) => `${r[0] || "(no ref)"} — ${r[2] || "?"} · ${fmtR(r[4])}`,
    blank: () => ["", new Date().toISOString().slice(0, 10), "", "", 0, "", "Open"],
    fields: (r) => [
      { key: "ref", label: "PO reference", type: "text", value: r[0] },
      { key: "date", label: "Date", type: "date", value: r[1] },
      { key: "supplier", label: "Supplier", type: "select", options: ["", ...DATA.finProc.suppliers.map((s) => s[0])], value: r[2] },
      { key: "desc", label: "Description", type: "text", value: r[3], required: true },
      { key: "amount", label: "Amount (R)", type: "number", value: r[4], min: 0 },
      { key: "req", label: "Requisition ref.", type: "select", options: ["", ...DATA.finProc.requisitions.map((q) => q[0]).filter(Boolean)], value: r[5] },
      { key: "status", label: "Status", type: "select", options: PO_STATUSES, value: r[6] },
    ],
    write: (r, o) => { r[0] = o.ref; r[1] = o.date; r[2] = o.supplier; r[3] = o.desc; r[4] = parseFloat(o.amount) || 0; r[5] = o.req; r[6] = o.status; },
  }),
  payments: () => ({
    title: "Payments", arr: DATA.finProc.payments, section: "fin_payments",
    rowLabel: (r) => `${r[0] || "?"} — ${r[1]} · ${fmtR(r[3])}`,
    blank: () => [new Date().toISOString().slice(0, 10), "", "", 0, "EFT", "", "", "Pending"],
    fields: (r) => [
      { key: "date", label: "Date", type: "date", value: r[0] },
      { key: "payee", label: "Payee", type: "text", value: r[1], required: true },
      { key: "desc", label: "Description", type: "text", value: r[2] },
      { key: "amount", label: "Amount (R)", type: "number", value: r[3], min: 0 },
      { key: "method", label: "Method", type: "select", options: ["EFT", "Cash", "Card", "Cheque", "Debit order"], value: r[4] || "EFT" },
      { key: "po", label: "PO reference", type: "select", options: ["", ...DATA.finProc.pos.map((x) => x[0]).filter(Boolean)], value: r[5] },
      { key: "bankref", label: "Bank reference", type: "text", value: r[6] },
      { key: "status", label: "Status", type: "select", options: PAY_STATUSES, value: r[7] },
    ],
    write: (r, o) => { r[0] = o.date; r[1] = o.payee; r[2] = o.desc; r[3] = parseFloat(o.amount) || 0; r[4] = o.method; r[5] = o.po; r[6] = o.bankref; r[7] = o.status; },
  }),
};

/* listEditor configs — Land & Assets (infra + maintenance) and Productivity */
const ASSET_EDITORS = {
  infrastructure: () => ({
    title: "Infrastructure", arr: DATA.assets.infrastructure, section: "infrastructure",
    rowLabel: (r) => `${r[0]} — ${r[5]}`,
    blank: () => ["", "Water", "", new Date().getFullYear(), 0, "Fair", "In use", ""],
    fields: (r) => [
      { key: "name", label: "Asset name", type: "text", value: r[0], required: true },
      { key: "itype", label: "Type", type: "select", options: INFRA_TYPES, value: r[1] },
      { key: "loc", label: "Location", type: "text", value: r[2] },
      { key: "year", label: "Year installed", type: "number", value: r[3] },
      { key: "value", label: "Replacement value (R)", type: "number", value: r[4], min: 0 },
      { key: "cond", label: "Condition", type: "select", options: CONDITIONS, value: r[5] },
      { key: "status", label: "Status", type: "text", value: r[6] },
      { key: "notes", label: "Notes", type: "textarea", value: r[7] },
    ],
    write: (r, o) => { r[0] = o.name; r[1] = o.itype; r[2] = o.loc; r[3] = parseFloat(o.year) || 0; r[4] = parseFloat(o.value) || 0; r[5] = o.cond; r[6] = o.status; r[7] = o.notes; },
  }),
  maintenance: () => ({
    title: "Maintenance tasks", arr: DATA.assets.maintenance, section: "asset_maintenance",
    rowLabel: (r) => `${r[0]} — ${r[2]} (${r[7]})`,
    blank: () => ["", "Infrastructure", "", new Date().toISOString().slice(0, 10), "", 0, "", "Scheduled", ""],
    fields: (r) => [
      { key: "asset", label: "Asset", type: "text", value: r[0], required: true },
      { key: "kind", label: "Kind", type: "select", options: ["Infrastructure", "Movable", "Land"], value: r[1] },
      { key: "task", label: "Task", type: "text", value: r[2], required: true },
      { key: "sched", label: "Scheduled date", type: "date", value: r[3] },
      { key: "done", label: "Completed date", type: "date", value: r[4] },
      { key: "cost", label: "Cost (R)", type: "number", value: r[5], min: 0 },
      { key: "resp", label: "Responsible", type: "text", value: r[6] },
      { key: "status", label: "Status", type: "select", options: MAINT_STATUSES, value: r[7] },
      { key: "notes", label: "Notes", type: "textarea", value: r[8] },
    ],
    write: (r, o) => { r[0] = o.asset; r[1] = o.kind; r[2] = o.task; r[3] = o.sched; r[4] = o.done; r[5] = parseFloat(o.cost) || 0; r[6] = o.resp; r[7] = o.status; r[8] = o.notes; },
  }),
};
const PROD_EDITORS = {
  enterprises: (etype) => ({
    title: "Production enterprises", arr: DATA.productivity.enterprises, section: "prod_enterprises",
    rowLabel: (r) => `${r[1]} (${r[0]}) — ${r[6]}`,
    blank: () => [etype || "Crop", "", "", 0, "", "", "Active", ""],
    fields: (r) => [
      { key: "etype", label: "Type", type: "select", options: ["Crop", "Orchard", "Timber", "Livestock", "Other"], value: r[0] || "Crop" },
      { key: "name", label: "Enterprise name", type: "text", value: r[1], required: true },
      { key: "portion", label: "Portion / location", type: "text", value: r[2] },
      { key: "area", label: "Area (ha)", type: "number", value: r[3], min: 0 },
      { key: "units", label: "Scale (e.g. “420 head”, “4 400 trees”)", type: "text", value: r[4] },
      { key: "manager", label: "Manager / operator", type: "text", value: r[5] },
      { key: "status", label: "Status", type: "select", options: ENTERPRISE_STATUSES, value: r[6] },
      { key: "notes", label: "Notes", type: "textarea", value: r[7] },
    ],
    write: (r, o) => { r[0] = o.etype; r[1] = o.name; r[2] = o.portion; r[3] = parseFloat(o.area) || 0; r[4] = o.units; r[5] = o.manager; r[6] = o.status; r[7] = o.notes; },
  }),
  water: () => ({
    title: "Water sources", arr: DATA.productivity.water, section: "prod_water",
    rowLabel: (r) => `${r[0]} (${r[1]})`,
    blank: () => ["", "Borehole", 0, 0, "", "Active", ""],
    fields: (r) => [
      { key: "name", label: "Source name", type: "text", value: r[0], required: true },
      { key: "source", label: "Type", type: "select", options: WATER_SOURCES, value: r[1] },
      { key: "alloc", label: "Licensed allocation (m³/yr)", type: "number", value: r[2], min: 0 },
      { key: "usage", label: "Recorded use (m³)", type: "number", value: r[3], min: 0 },
      { key: "lic", label: "Licence reference", type: "text", value: r[4] },
      { key: "status", label: "Status", type: "select", options: ["Active", "Dormant", "Decommissioned"], value: r[5] },
      { key: "notes", label: "Notes", type: "textarea", value: r[6] },
    ],
    write: (r, o) => { r[0] = o.name; r[1] = o.source; r[2] = parseFloat(o.alloc) || 0; r[3] = parseFloat(o.usage) || 0; r[4] = o.lic; r[5] = o.status; r[6] = o.notes; },
  }),
  records: (rtype) => ({
    title: (rtype || "Production") + " records", arr: DATA.productivity.records, section: "prod_records",
    rowLabel: (r) => `${r[0]} · ${r[1] || "—"} — ${r[3]}`,
    blank: () => [rtype || "Inputs", "", "", "", 0, "", 0],
    fields: (r) => [
      { key: "rtype", label: "Record type", type: "select", options: ["Labour", "Inputs", "Harvest", "Sales"], value: r[0] || "Inputs" },
      { key: "ent", label: "Enterprise", type: "select", options: ["", ...DATA.productivity.enterprises.map((e) => e[1])], value: r[1] },
      { key: "period", label: "Period (e.g. “2026 Q1”)", type: "text", value: r[2] },
      { key: "desc", label: "Description", type: "text", value: r[3], required: true },
      { key: "qty", label: "Quantity", type: "number", value: r[4], min: 0 },
      { key: "unit", label: "Unit (kg, tonne, head…)", type: "text", value: r[5] },
      { key: "amount", label: "Amount / value (R)", type: "number", value: r[6], min: 0 },
    ],
    write: (r, o) => { r[0] = o.rtype; r[1] = o.ent; r[2] = o.period; r[3] = o.desc; r[4] = parseFloat(o.qty) || 0; r[5] = o.unit; r[6] = parseFloat(o.amount) || 0; },
  }),
};

/* listEditor configs — Commercialisation registers */
const COM_EDITORS = {
  markets: () => ({
    title: "Markets", arr: DATA.commercial.markets, section: "markets",
    rowLabel: (r) => `${r[0]} → ${r[1] || "?"} (${r[6]})`,
    blank: () => ["", "", "Contract", "", "", "None", "Exploring", ""],
    fields: (r) => [
      { key: "commodity", label: "Commodity", type: "text", value: r[0], required: true },
      { key: "buyer", label: "Buyer", type: "text", value: r[1] },
      { key: "channel", label: "Channel", type: "select", options: ["Contract", "Spot", "Auction", "Local", "Export"], value: r[2] || "Contract" },
      { key: "volume", label: "Volume", type: "text", value: r[3] },
      { key: "price", label: "Price basis", type: "text", value: r[4] },
      { key: "agreement", label: "Agreement", type: "select", options: AGREEMENT_STATES, value: r[5] },
      { key: "status", label: "Status", type: "select", options: MARKET_STATUSES, value: r[6] },
      { key: "notes", label: "Notes", type: "textarea", value: r[7] },
    ],
    write: (r, o) => { r[0] = o.commodity; r[1] = o.buyer; r[2] = o.channel; r[3] = o.volume; r[4] = o.price; r[5] = o.agreement; r[6] = o.status; r[7] = o.notes; },
  }),
  partnerships: () => ({
    title: "Partnerships", arr: DATA.commercial.partnerships, section: "partnerships",
    rowLabel: (r) => `${r[0]} (${r[1]}) — ${r[5]}`,
    blank: () => ["", "Technical", "", "", "", "Active", ""],
    fields: (r) => [
      { key: "partner", label: "Partner", type: "text", value: r[0], required: true },
      { key: "ptype", label: "Type", type: "select", options: PARTNER_TYPES, value: r[1] },
      { key: "purpose", label: "Purpose", type: "textarea", value: r[2] },
      { key: "start", label: "Start date", type: "date", value: r[3] },
      { key: "end", label: "End date", type: "date", value: r[4] },
      { key: "status", label: "Status", type: "select", options: PARTNER_STATUSES, value: r[5] },
      { key: "notes", label: "Notes", type: "textarea", value: r[6] },
    ],
    write: (r, o) => { r[0] = o.partner; r[1] = o.ptype; r[2] = o.purpose; r[3] = o.start; r[4] = o.end; r[5] = o.status; r[6] = o.notes; },
  }),
  revenue: () => ({
    title: "Revenue streams", arr: DATA.commercial.revenue, section: "revenue_streams",
    rowLabel: (r) => `${r[0]} — ${fmtR(r[2])}/yr`,
    blank: () => ["", "Enterprise sales", 0, true, "Active", ""],
    fields: (r) => [
      { key: "stream", label: "Stream", type: "text", value: r[0], required: true },
      { key: "source", label: "Source", type: "select", options: REVENUE_SOURCES, value: r[1] },
      { key: "amount", label: "Annual amount (R)", type: "number", value: r[2], min: 0 },
      { key: "recurring", label: "Recurring", type: "select", options: ["Yes", "No"], value: r[3] ? "Yes" : "No" },
      { key: "status", label: "Status", type: "select", options: ["Projected", "Active", "Ended"], value: r[4] },
      { key: "notes", label: "Notes", type: "textarea", value: r[5] },
    ],
    write: (r, o) => { r[0] = o.stream; r[1] = o.source; r[2] = parseFloat(o.amount) || 0; r[3] = o.recurring === "Yes"; r[4] = o.status; r[5] = o.notes; },
  }),
};

/* listEditor configs — Administration + HR */
const ADMIN_EDITORS = {
  correspondence: () => ({
    title: "Correspondence", arr: DATA.admin.correspondence, section: "admin_correspondence",
    rowLabel: (r) => `${r[0] || "(no ref)"} — ${(r[4] || "").slice(0, 44)}`,
    blank: () => ["", "Incoming", new Date().toISOString().slice(0, 10), "", "", "Email", "", "", "Open"],
    fields: (r) => [
      { key: "ref", label: "Reference", type: "text", value: r[0] },
      { key: "dir", label: "Direction", type: "select", options: ["Incoming", "Outgoing"], value: r[1] },
      { key: "date", label: "Date", type: "date", value: r[2] },
      { key: "party", label: "Party", type: "text", value: r[3] },
      { key: "subject", label: "Subject", type: "text", value: r[4], required: true },
      { key: "channel", label: "Channel", type: "select", options: ["Email", "Letter", "Hand delivery", "Fax", "Other"], value: r[5] || "Email" },
      { key: "due", label: "Response due", type: "date", value: r[6] },
      { key: "owner", label: "Owner", type: "text", value: r[7] },
      { key: "status", label: "Status", type: "select", options: CORR_STATUSES, value: r[8] },
    ],
    write: (r, o) => { r[0] = o.ref; r[1] = o.dir; r[2] = o.date; r[3] = o.party; r[4] = o.subject; r[5] = o.channel; r[6] = o.due; r[7] = o.owner; r[8] = o.status; },
  }),
  doa: () => ({
    title: "Delegation of authority", arr: DATA.admin.doa, section: "admin_doa",
    rowLabel: (r) => `${r[0]} (${r[2] || "any"}) → ${r[3] || "?"}`,
    blank: () => ["", "Finance", "", "", "", ""],
    fields: (r) => [
      { key: "fn", label: "Function / decision", type: "text", value: r[0], required: true },
      { key: "cat", label: "Category", type: "select", options: ["Finance", "Land", "HR", "Beneficiary", "Governance", "Projects", "Other"], value: r[1] || "Finance" },
      { key: "thr", label: "Threshold (e.g. “up to R25 000”)", type: "text", value: r[2] },
      { key: "app", label: "Approver", type: "text", value: r[3] },
      { key: "sec", label: "Secondary approver", type: "text", value: r[4] },
      { key: "ref", label: "Policy / resolution reference", type: "text", value: r[5] },
    ],
    write: (r, o) => { r[0] = o.fn; r[1] = o.cat; r[2] = o.thr; r[3] = o.app; r[4] = o.sec; r[5] = o.ref; },
  }),
  policies: () => ({
    title: "Policies & SOPs", arr: DATA.admin.policies, section: "admin_policies",
    rowLabel: (r) => `${r[0]} — ${r[6]}`,
    blank: () => ["", "Governance", "v1.0", "", "", "", "Draft"],
    fields: (r) => [
      { key: "title", label: "Policy / SOP title", type: "text", value: r[0], required: true },
      { key: "cat", label: "Category", type: "text", value: r[1] },
      { key: "ver", label: "Version", type: "text", value: r[2] },
      { key: "adopted", label: "Adopted on", type: "date", value: r[3] },
      { key: "review", label: "Review due", type: "date", value: r[4] },
      { key: "owner", label: "Owner", type: "text", value: r[5] },
      { key: "status", label: "Status", type: "select", options: POLICY_STATUSES, value: r[6] },
    ],
    write: (r, o) => { r[0] = o.title; r[1] = o.cat; r[2] = o.ver; r[3] = o.adopted; r[4] = o.review; r[5] = o.owner; r[6] = o.status; },
  }),
  records: () => ({
    title: "Records index", arr: DATA.admin.records, section: "admin_records",
    rowLabel: (r) => `${r[0]} — ${r[6]}`,
    blank: () => ["", "", "Digital", "", "", "", "Current"],
    fields: (r) => [
      { key: "series", label: "Record series", type: "text", value: r[0], required: true },
      { key: "desc", label: "What it contains", type: "textarea", value: r[1] },
      { key: "medium", label: "Medium", type: "select", options: MEDIA, value: r[2] },
      { key: "loc", label: "Location", type: "text", value: r[3] },
      { key: "cust", label: "Custodian", type: "text", value: r[4] },
      { key: "ret", label: "Retention period", type: "text", value: r[5] },
      { key: "status", label: "Status", type: "select", options: RECORD_STATUSES, value: r[6] },
    ],
    write: (r, o) => { r[0] = o.series; r[1] = o.desc; r[2] = o.medium; r[3] = o.loc; r[4] = o.cust; r[5] = o.ret; r[6] = o.status; },
  }),
};
const HR_EDITORS = {
  staff: () => ({
    title: "Staff register", arr: DATA.hr.staff, section: "hr_staff",
    rowLabel: (r) => `${r[1]} — ${r[2] || "?"} (${r[7]})`,
    blank: () => ["", "", "", "Permanent", "", "", "", "Active"],
    fields: (r) => [
      { key: "ref", label: "Employee ref.", type: "text", value: r[0] },
      { key: "name", label: "Full name", type: "text", value: r[1], required: true },
      { key: "pos", label: "Position", type: "text", value: r[2] },
      { key: "type", label: "Employment type", type: "select", options: EMP_TYPES, value: r[3] },
      { key: "start", label: "Start date", type: "date", value: r[4] },
      { key: "reports", label: "Reports to", type: "text", value: r[5] },
      { key: "band", label: "Salary band", type: "text", value: r[6] },
      { key: "status", label: "Status", type: "select", options: STAFF_STATUSES, value: r[7] },
    ],
    write: (r, o) => { r[0] = o.ref; r[1] = o.name; r[2] = o.pos; r[3] = o.type; r[4] = o.start; r[5] = o.reports; r[6] = o.band; r[7] = o.status; },
  }),
  positions: () => ({
    title: "Positions", arr: DATA.hr.positions, section: "hr_positions",
    rowLabel: (r) => `${r[0]} — ${r[5]}`,
    blank: () => ["", "", "", "", 1, "Vacant"],
    fields: (r) => [
      { key: "title", label: "Position title", type: "text", value: r[0], required: true },
      { key: "dept", label: "Department", type: "text", value: r[1] },
      { key: "reports", label: "Reports to", type: "text", value: r[2] },
      { key: "inc", label: "Incumbent", type: "text", value: r[3] },
      { key: "hc", label: "Budgeted heads", type: "number", value: r[4], min: 0 },
      { key: "status", label: "Status", type: "select", options: POS_STATUSES, value: r[5] },
    ],
    write: (r, o) => { r[0] = o.title; r[1] = o.dept; r[2] = o.reports; r[3] = o.inc; r[4] = parseFloat(o.hc) || 0; r[5] = o.status; },
  }),
  payroll: () => ({
    title: "Payroll summaries", arr: DATA.hr.payroll, section: "hr_payroll",
    rowLabel: (r) => `${r[0]} — ${fmtR(r[4])} (${r[7]})`,
    blank: () => [new Date().toISOString().slice(0, 7), 0, 0, 0, 0, "", "", "Draft"],
    fields: (r) => [
      { key: "period", label: "Period (YYYY-MM)", type: "text", value: r[0], required: true },
      { key: "hc", label: "Headcount", type: "number", value: r[1], min: 0 },
      { key: "gross", label: "Gross (R)", type: "number", value: r[2], min: 0 },
      { key: "ded", label: "Deductions (R)", type: "number", value: r[3], min: 0 },
      { key: "net", label: "Net paid (R)", type: "number", value: r[4], min: 0 },
      { key: "paye", label: "PAYE reference", type: "text", value: r[5] },
      { key: "uif", label: "UIF reference", type: "text", value: r[6] },
      { key: "status", label: "Status", type: "select", options: PAYROLL_STATUSES, value: r[7] },
    ],
    write: (r, o) => { r[0] = o.period; r[1] = parseFloat(o.hc) || 0; r[2] = parseFloat(o.gross) || 0; r[3] = parseFloat(o.ded) || 0; r[4] = parseFloat(o.net) || 0; r[5] = o.paye; r[6] = o.uif; r[7] = o.status; },
  }),
};

const BUTTONS = {
  "edit-identity-btn": editIdentity, "edit-journey-btn": checkStageReadiness,
  "edit-committee-btn": editCommittee, "add-action-btn": () => editAction(null), "edit-masterfile-btn": editMasterFile,
  "edit-beneficiary-btn": editBeneficiary, "edit-land-btn": editLand, "edit-movable-btn": editMovable,
  "edit-leases-btn": editLeases, "edit-allocations-btn": editAllocations,
  "import-leases-btn": () => importModal(IMPORT.leases),
  "import-allocations-btn": () => importModal(IMPORT.allocations),
  "edit-permits-btn": editPermits, "edit-finance-btn": editFinanceFigures, "edit-categories-btn": editCategories,
  "add-project-btn": () => editProject(null), "edit-jobs-btn": editJobsByYear, "edit-impact-btn": editImpactFigures,
  "score-doc-btn": () => attachmentsModal("score", null, "Institutional Score — assessment document"),
  "score-rescan-btn": () => {
    const changed = syncAutoScore();
    if (changed && CAN_EDIT) { commit("score"); toast("Score updated from the latest data."); }
    else { renderScore(); toast(changed ? "Score updated locally (viewer — not saved)." : "Score already reflects the latest data."); }
  },
  "mf-general-btn": () => attachmentsModal("general", null, "CPA — general documents"),
  "import-actions-btn": () => importModal(IMPORT.actions),
  "import-committee-btn": () => importModal(IMPORT.committee),
  "import-masterfile-btn": () => importModal(IMPORT.masterfile),
  "import-land-btn": () => importModal(IMPORT.land),
  "import-movable-btn": () => importModal(IMPORT.movable),
  "import-permits-btn": () => importModal(IMPORT.permits),
  "import-categories-btn": () => importModal(IMPORT.categories),
  "import-projects-btn": () => importModal(IMPORT.projects),
};

/* ============ lifecycle ============ */
function renderCurrent() {
  syncEditFlag(currentView);
  try { RENDERERS[currentView](); } catch (e) { console.error(e); }
  applyRoleGate();
  a11yFixup();
}
/* keep dynamically-rendered content screen-reader friendly */
function a11yFixup() {
  if (!container) return;
  container.querySelectorAll("svg:not([aria-label]):not([aria-hidden])").forEach((s) => {
    s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
  });
  container.querySelectorAll("thead th:not([scope])").forEach((th) => th.setAttribute("scope", "col"));
  container.querySelectorAll(".table-wrap.scroll:not([tabindex])").forEach((w) => {
    w.setAttribute("tabindex", "0"); w.setAttribute("role", "region");
    w.setAttribute("aria-label", "Scrollable table");
  });
}
function applyRoleGate() {
  if (!container) return;
  // a Member looking at Finance / HR: read-only, with a note saying why
  if (BASE_EDIT && !CAN_EDIT && viewLocked(currentView)) {
    const v = container.querySelector("#view-" + currentView);
    if (v) {
      v.querySelectorAll('.card-head .btn:not(.view-ok), [id^="import-"], [id$="-toolbar"] .btn').forEach((e) => e.remove());
      if (!v.querySelector(".locked-note")) {
        const n = document.createElement("div");
        n.className = "illus-banner locked-note"; n.setAttribute("role", "note");
        n.textContent = `${MEMBER_LOCKED_VIEWS[currentView]} is read-only at the Member access level. An Admin or the Owner can make changes here.`;
        v.prepend(n);
      }
    }
  }
  if (CAN_EDIT) return;
  container.querySelectorAll(".inline-select").forEach((s) => { s.disabled = true; });
  container.querySelectorAll(".row-actions, .dc-edit").forEach((e) => e.remove());
}

/* "Verified on" date for the registration receipt: stamped the moment a member's verification
   becomes Verified (by any route — edit form, card, import, inline), cleared if it changes away.
   Compares with the row as loaded, so members who were already verified before this existed
   keep a blank date rather than being stamped "verified today". */
function stampVerifiedDates() {
  const today = new Date().toISOString().slice(0, 10);
  (DATA.beneficiaryCentre.register || []).forEach((r) => {
    if (r[9] === "Verified") {
      if (r[12]) return;
      let was = null;
      if (r._orig) { try { was = JSON.parse(r._orig)[9]; } catch (e) {} }
      if (!r._orig || was !== "Verified") r[12] = today;
    } else if (r[12]) r[12] = "";
  });
}
/* A household's Verification follows its members: Verified once every active member is verified, Pending
   while any is not. Disputed / Rejected are set by hand and left alone. Returns true if any household changed. */
function hhVerifCounts(ref) {
  const act = (DATA.beneficiaryCentre.register || []).filter((r) => r[5] === ref && r[8] === "Active");
  return { total: act.length, verified: act.filter((r) => r[9] === "Verified").length };
}
function syncHouseholdVerification() {
  let changed = false;
  (DATA.beneficiaryCentre.households || []).forEach((h) => {
    if (h[17] === "Disputed" || h[17] === "Rejected") return;
    const c = hhVerifCounts(h[0]);
    if (!c.total) return;
    const want = c.verified === c.total ? "Verified" : "Pending";
    if ((h[17] || "Pending") !== want) { h[17] = want; changed = true; }
  });
  return changed;
}
/* Member nos. follow the household (ODI) and family position, and are allocated on save:
   · a blank one gets the next free number — MCPA-004-D2-8 for a 2nd descendant of household MCPA-004, MCPA-004-ODI,
     MCPA-004-REP for a family representative, MCPA-004-TBC-n when the position isn't known (taken from the parent's
     generation when a parent is set), TBC-n for someone not linked to a household yet;
   · once someone added, changed or saved in this edit is linked to a household and position, a platform number in the
     wrong series (TBC-5, or MCPA-004-D1-3 after becoming a 2nd descendant, or another household's number) is replaced
     with the right one, and anyone recorded as their child is re-pointed to the new number.
   Numbers a CPA typed in its own style (e.g. KV-0007) are never changed, and rows nobody touched are left alone. */
function allocateRefs() {
  const reg = DATA.beneficiaryCentre.register || [];
  const taken = new Set(reg.map((r) => String(r[0] || "").trim()).filter(Boolean));
  const byRef = new Map(reg.filter((r) => r[0]).map((r) => [String(r[0]).trim(), r]));
  const ord = (n) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th");
  const touched = (r) => {
    if (!r._orig) return true;
    try { const o = JSON.parse(r._orig); return [0, 5, 11, 14].some((i) => String(o[i] ?? "") !== String(r[i] ?? "")); } catch (e) { return true; }
  };
  let n = 0;
  reg.forEach((r) => {
    const cur = String(r[0] || "").trim();
    if (cur && !touched(r)) return;
    const hh = String(r[5] || "").trim();
    let role = r[11] || "";
    if (levelOfRole(role) == null && !/^Family Representative/.test(role)) {
      const p = byRef.get(String(r[14] || "").trim()), pl = p ? levelOfRole(p[11]) ?? (/-ODI$/.test(p[0]) ? 0 : null) : null;
      if (pl != null) role = `${ord(pl + 1)} Descendant`;
    }
    if (cur) taken.delete(cur);
    let next = refForPosition(cur, hh, role, taken);
    if (next === "") { let k = 1; while (taken.has(`TBC-${k}`)) k++; next = `TBC-${k}`; }
    if (next) {
      r[0] = next; n++;
      if (cur) { reg.forEach((c) => { if (String(c[14] || "").trim() === cur) c[14] = next; }); byRef.delete(cur); }
      byRef.set(next, r);
    }
    taken.add(r[0]);
  });
  return n;
}
/* Re-read the org after someone else's change. A reload must never overwrite an edit of our own:
   it waits while a save is running or an edit window is open, and a reload that overlapped a save
   (its reads may predate our write — the "verified member flips back to Pending" bug) is thrown
   away and done again once the save has finished. */
let loadSeq = 0, committing = 0;
async function refreshFromServer() {
  if (!orgId) return;
  if (committing || document.querySelector(".modal-scrim")) { pendingRemote = true; return; }
  const oid = orgId, seq = ++loadSeq;
  let fresh;
  try { fresh = await repo.loadOrg(oid); } catch (e) { return; }
  if (oid !== orgId) return;
  if (seq !== loadSeq || committing || document.querySelector(".modal-scrim")) { pendingRemote = true; return; }
  DATA = fresh;
  try { if (syncAutoScore() && BASE_EDIT) await repo.saveSection(orgId, "score", DATA); } catch (e) {}
  if (BASE_EDIT) maybeFlagStageReadiness().catch(() => {});
  renderCurrent();
  if (onChange) onChange();
}
async function commit(section) {
  if (!CAN_EDIT || !orgId) return;
  committing++; loadSeq++;   // any reload already in flight is now stale
  try { await commitNow(section); } finally { committing--; }
}
async function commitNow(section) {
  if (section === "beneficiaries") { allocateRefs(); stampVerifiedDates(); }
  // members whose status is changing to Deceased in this save (compared with the row as loaded)
  const newlyDeceased = section !== "beneficiaries" ? [] : (DATA.beneficiaryCentre.register || []).filter((r) => {
    if (!r._id || !r._orig || r[8] !== "Deceased") return false;
    try { return JSON.parse(r._orig)[8] !== "Deceased"; } catch (e) { return false; }
  });
  suppressRemoteUntil = Date.now() + 2500;
  let saved = true;
  try {
    await repo.saveSection(orgId, section, DATA);
  } catch (e) {
    saved = false;
    toast("Couldn't save: " + (e?.message || e), true);
    try { DATA = await repo.loadOrg(orgId); } catch (_) {}
  }
  if (section === "beneficiaries" && saved) queueDeathNotices(newlyDeceased);
  if (section === "beneficiaries" && saved && syncHouseholdVerification()) {
    try { await repo.saveSection(orgId, "households", DATA); } catch (e) { toast("Couldn't update household verification: " + (e?.message || e), true); }
  }
  // The Institutional Score is a live reflection of the other registers —
  // any commit here may have moved an auto-scored criterion, so re-scan and
  // persist the score alongside whatever the caller just saved.
  if (section !== "score") {
    try { if (syncAutoScore()) await repo.saveSection(orgId, "score", DATA); } catch (e) {}
  }
  maybeFlagStageReadiness().catch(() => {});
  suppressRemoteUntil = Date.now() + 1500;
  renderCurrent();
  if (onChange) onChange();
}

export function setOnChange(fn) { onChange = fn; }

export async function initDashboard({ orgId: oid, role, preload, noRealtime }) {
  orgId = oid;
  ROLE = role;
  BASE_EDIT = role !== "viewer";
  CAN_EDIT = BASE_EDIT;
  DATA = preload || (await repo.loadOrg(orgId));
  try { if (syncAutoScore() && BASE_EDIT) await repo.saveSection(orgId, "score", DATA); } catch (e) {}
  if (BASE_EDIT) maybeFlagStageReadiness().catch(() => {});
  if (channel) repo.unsubscribe(channel);
  if (noRealtime) { channel = null; return; }
  channel = repo.subscribe(orgId, () => {
    if (!committing && Date.now() < suppressRemoteUntil) return;   // our own write echoing back
    refreshFromServer();
  });
}

export function destroyDashboard() {
  if (channel) { repo.unsubscribe(channel); channel = null; }
  DATA = null; orgId = null; container = null;
  rendered.clear();
}

export function mountView(el, viewId) {
  container = el;
  el.classList.add("cpa-dash");
  el.innerHTML = VIEW_HTML;
  // one persistent "this is demo data" note above every view (brief: never
  // present example data as a real client assessment)
  if (isDemoOrg()) {
    const b = document.createElement("div");
    b.className = "illus-banner";
    b.setAttribute("role", "note");
    b.textContent = "Illustrative CPA360 assessment — this workspace is the Kwezi Valley demo dataset, not a real CPA.";
    el.insertBefore(b, el.firstChild);
  }
  currentView = NAV.some((n) => n.id === viewId) ? viewId : "exec";
  if (!CAN_EDIT) {
    // viewers keep read-only affordances (.view-ok = open the document viewer);
    // everything else that edits or imports goes away
    el.querySelectorAll("#actions-toolbar, #projects-toolbar").forEach((e) => e.remove());
    el.querySelectorAll('.card-head .btn:not(.view-ok), [id^="import-"]').forEach((e) => e.remove());
  }
  Object.entries(BUTTONS).forEach(([id, fn]) => {
    const b = el.querySelector("#" + id);
    if (b) b.addEventListener("click", fn);
  });
  el.addEventListener("click", (e) => {
    const g = e.target.closest && e.target.closest("[data-goto]");
    if (g && el.contains(g)) location.hash = g.dataset.goto;
  });
  el.querySelectorAll("svg:not([aria-label])").forEach((s) => { s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false"); });
  el.querySelectorAll("thead th:not([scope])").forEach((th) => th.setAttribute("scope", "col"));
  rendered.clear();
  showView(currentView);
}

export function showView(name, tab) {
  if (!RENDERERS[name]) name = "exec";
  currentView = name;
  if (tab) { SUBTAB[name] = tab; rendered.delete(name); }
  container.querySelectorAll(".view").forEach((v) => v.classList.toggle("hidden", v.id !== "view-" + name));
  if (!rendered.has(name)) { renderCurrent(); rendered.add(name); }
  else { syncEditFlag(name); applyRoleGate(); }
  window.scrollTo({ top: 0 });
}

/* consolidated "needs attention" list — shared by the shell + exec dashboard */
function computeAlerts() {
  if (!DATA) return [];
  const now = new Date(), a = [];
  const dn = (DATA.deathNotices || []).length;
  if (dn) a.push({ tone: "warning", text: `${dn} condolence notice${dn > 1 ? "s" : ""} waiting to be reviewed and sent`, goto: "#/v/communication" });
  const inNew = DATA.intakeNew || 0;
  if (inNew) a.push({ tone: "warning", text: `${inNew} document submission${inNew > 1 ? "s" : ""} from members waiting in Intake`, goto: "#/v/beneficiary/intake" });
  const overdue = DATA.actions.filter((x) => x[5] === "Overdue");
  if (overdue.length) a.push({ tone: "critical", text: `${overdue.length} action${overdue.length > 1 ? "s" : ""} overdue`, goto: "#/v/actions" });
  const soon = DATA.actions.filter((x) => {
    if (x[5] === "Completed" || !x[4]) return false;
    const d = (new Date(x[4]) - now) / 86400000; return d >= 0 && d <= 14;
  });
  if (soon.length) a.push({ tone: "warning", text: `${soon.length} action${soon.length > 1 ? "s" : ""} due within 14 days`, goto: "#/v/actions" });
  const gcOver = (DATA.governance?.calendar || []).filter((r) => r[2] && new Date(r[2]) < now && r[5] !== "Done").length;
  if (gcOver) a.push({ tone: "critical", text: `${gcOver} governance-calendar item${gcOver > 1 ? "s" : ""} past due`, goto: "#/v/profile" });
  const grAll = DATA.governance?.reports || [];
  const grLate = grAll.filter((r) => govEff(r) === "Overdue").length;
  if (grLate) a.push({ tone: "critical", text: `${grLate} Department return${grLate > 1 ? "s" : ""} overdue`, goto: "#/v/profile/reports" });
  const grSoon = grAll.filter((r) => !GOV_DONE.includes(r[5]) && r[4] && (new Date(r[4] + "T23:59:59") - now) / 86400000 >= 0 && (new Date(r[4] + "T23:59:59") - now) / 86400000 <= 30).length;
  if (grSoon) a.push({ tone: "warning", text: `${grSoon} Department return${grSoon > 1 ? "s" : ""} due within 30 days`, goto: "#/v/profile/reports" });
  const lease = (DATA.assets.leases || []).filter((r) => ["Expiring Soon", "Expired"].includes(r[7])).length;
  if (lease) a.push({ tone: "warning", text: `${lease} land lease${lease > 1 ? "s" : ""} expiring or expired`, goto: "#/v/assets" });
  const unrec = (DATA.finProc?.transactions || []).filter((r) => !r[7]).length;
  if (unrec) a.push({ tone: "info", text: `${unrec} transaction${unrec > 1 ? "s" : ""} not reconciled`, goto: "#/v/finance" });
  const disp = (DATA.beneficiaryCentre?.disputes || []).filter((r) => r[5] !== "Resolved").length;
  if (disp) a.push({ tone: "warning", text: `${disp} beneficiary dispute${disp > 1 ? "s" : ""} open`, goto: "#/v/beneficiary" });
  const bdToday = birthdayDue(0).length, bdWeek = birthdayDue(7).length;
  if (bdToday) a.push({ tone: "info", text: `${bdToday} member birthday${bdToday > 1 ? "s" : ""} today — send a wish`, goto: "#/v/beneficiary/birthdays" });
  else if (bdWeek) a.push({ tone: "info", text: `${bdWeek} member birthday${bdWeek > 1 ? "s" : ""} in the next 7 days`, goto: "#/v/beneficiary/birthdays" });
  const posterN = CAN_EDIT && !posterDoneToday(orgId, isoDay(now)) ? posterPeople(0).people.length : 0;
  if (posterN) a.push({ tone: "info", text: `${posterN} birthday${posterN > 1 ? "s" : ""} today — make the shoutout poster for WhatsApp Status`, goto: "#/v/beneficiary/birthdays" });
  const pend = (DATA.beneficiaryCentre?.register || []).filter((r) => r[9] === "Pending").length;
  if (pend) a.push({ tone: "info", text: `${pend} beneficiar${pend > 1 ? "ies" : "y"} pending verification`, goto: "#/v/beneficiary" });
  const noReqPO = (DATA.finProc?.pos || []).filter((r) => !r[5] && r[6] !== "Cancelled").length;
  if (noReqPO) a.push({ tone: "critical", text: `${noReqPO} purchase order${noReqPO > 1 ? "s" : ""} with no requisition`, goto: "#/v/finance/pos" });
  const maintOver = (DATA.assets.maintenance || []).filter((r) => r[7] !== "Completed" && r[3] && new Date(r[3]) < now).length;
  if (maintOver) a.push({ tone: "warning", text: `${maintOver} maintenance task${maintOver > 1 ? "s" : ""} overdue`, goto: "#/v/assets/maintenance" });
  const curGate = DATA.gates.find((g) => g.state === "current");
  if (curGate && curGate.updated_at) {
    const stalledDays = Math.floor((now - new Date(curGate.updated_at)) / 86400000);
    if (stalledDays >= 90)
      a.push({ tone: "warning", text: `No progress on Stage ${curGate.n} (${curGate.name}) in ${stalledDays} days`, goto: "#/v/journey" });
  }
  return a;
}

function isDemoOrg() {
  return DATA && (DATA.cpa.reg === "CPA 2005/0000142/00" || /kwezi valley/i.test(DATA.cpa.name || ""));
}
function nextStep() {
  const now = new Date();
  const overdue = DATA.actions.filter((x) => x[5] === "Overdue");
  if (overdue.length)
    return { line: `Clear ${overdue.length} overdue action${overdue.length > 1 ? "s" : ""} — start with "${(overdue[0][2] || "").slice(0, 60)}".`, label: "Open Action Tracker", goto: "#/v/actions" };
  const lowest = [...DATA.score.domains].sort((x, y) => domainScore(x) / (x.weight || 1) - domainScore(y) / (y.weight || 1))[0];
  if (lowest && domainScore(lowest) / (lowest.weight || 1) < 0.45)
    return { line: `${lowest.name} is your weakest domain at ${domainScore(lowest)}/${lowest.weight}. Focus improvement here.`, label: "View performance", goto: "#/v/score" };
  const cur = DATA.gates.find((g) => g.state === "current") || { n: 7 };
  if (cur.n < 7) {
    const nxt = JOURNEY.find((s) => s.n === cur.n + 1);
    return { line: `Systems are holding. Work toward Stage ${cur.n + 1}: ${nxt ? nxt.key : ""} — ${nxt ? nxt.blurb : ""}`, label: "Open the Journey", goto: "#/v/journey" };
  }
  return { line: `You're at the final stage. Sustain investment readiness and keep the score above 85.`, label: "View performance", goto: "#/v/score" };
}

/* headline snapshot for the shell (journey strip, notifications, topbar) */
export function dashSummary() {
  if (!DATA) return null;
  const total = scoreTotal();
  const band = maturityBand(total);
  const cur = DATA.gates.find((g) => g.state === "current") || DATA.gates[0] || { n: 1, name: "Assess" };
  return {
    score: total, band: band.name, stageN: cur.n, stageName: cur.name,
    journey: DATA.gates.map((g) => ({ n: g.n, name: g.name, state: g.state })),
    alerts: computeAlerts().slice(0, 6),
    cpaName: DATA.cpa.name,
  };
}

export function printPack() {
  Object.keys(RENDERERS).forEach((k) => { if (!rendered.has(k)) { try { RENDERERS[k](); rendered.add(k); } catch (e) {} } });
  applyRoleGate();
  const d = new Date().toLocaleDateString("en-ZA", { year: "numeric", month: "long", day: "numeric" });
  const ph = container.querySelector("#print-header");
  // Brand Box: the CPA's own logo/colors on the printed board pack, when set — see #/brand.
  const primary = DATA.cpa.brandPrimary || "#132a4f";
  const logo = DATA.cpa.logoDataUrl ? `<img src="${DATA.cpa.logoDataUrl}" alt="" style="max-height:38px;max-width:140px;">` : "";
  if (ph) ph.innerHTML =
    `<div style="display:flex;align-items:center;gap:10px;">
       ${logo}
       <div>
         <div style="font-family:var(--font-display);font-weight:800;font-size:17px;color:${esc(primary)};">${esc(DATA.cpa.name)}</div>
         <div style="font-size:12px;color:#444;margin-top:2px;">${esc(DATA.cpa.reg)} · Generated ${d}
           ${DATA.cpa.brandFooter ? " · " + esc(DATA.cpa.brandFooter) : ""} · CPA360&trade; Command Center</div>
       </div>
     </div>`;
  window.print();
}

/* poll: apply a deferred remote refresh once modals are closed */
setInterval(async () => {
  if (pendingRemote && orgId && !committing && !document.querySelector(".modal-scrim")) {
    pendingRemote = false;
    refreshFromServer();
  }
}, 1500);

/* ============ view markup (verbatim from the Command Center) ============ */
const VIEW_HTML = `
  <div class="print-only" id="print-header"></div>

  <section class="view" id="view-exec">
    <div class="dash-bar" id="dash-bar"></div>
    <div class="dash-grid" id="exec-grid">
      <div class="dw" data-w="next"><div class="ex-next" id="exec-next"></div></div>
      <div class="dw" data-w="score"><div class="exec-top" id="exec-top"></div></div>

      <div class="dw" data-w="priority"><div class="card exec-priority">
        <div class="card-head"><div><h3>Priority actions</h3>
          <span class="hint">The open items that need the Committee's attention, most urgent first.</span></div>
          <button class="btn view-ok" data-goto="#/v/actions" type="button">Open Action Tracker</button></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Action</th><th>Owner</th><th>Due</th><th>Priority</th><th>Status</th></tr></thead>
          <tbody id="exec-actions"></tbody>
        </table></div>
      </div></div>

      <div class="dw" data-w="domains"><div class="card"><div class="card-head"><h3>Performance by domain</h3>
        <button class="btn view-ok" data-goto="#/v/score" type="button">View performance</button></div>
        <div id="exec-domains"></div></div></div>
      <div class="dw" data-w="attention"><div class="card"><div class="card-head"><h3>What needs attention</h3></div>
        <ul class="exec-list" id="exec-attention"></ul></div></div>

      <div class="dw" data-w="deadlines"><div class="card"><div class="card-head"><h3>Upcoming deadlines</h3></div>
        <ul class="exec-list" id="exec-deadlines"></ul></div></div>
      <div class="dw" data-w="finance"><div class="card"><div class="card-head"><h3>Financial alerts</h3>
        <button class="btn view-ok" data-goto="#/v/finance" type="button">Open finance</button></div>
        <ul class="exec-list" id="exec-finance"></ul></div></div>

      <div class="dw" data-w="projects"><div class="card"><div class="card-head"><h3>Project status</h3>
        <button class="btn view-ok" data-goto="#/v/projects" type="button">Open projects</button></div>
        <ul class="exec-list" id="exec-projects"></ul></div></div>
      <div class="dw" data-w="docs"><div class="card"><div class="card-head"><h3>Recent documents</h3>
        <button class="btn view-ok" data-goto="#/v/masterfile" type="button">Master File</button></div>
        <ul class="exec-list" id="exec-docs"></ul></div></div>

      <div class="dw" data-w="bene" hidden><div class="card"><div class="card-head"><h3>Beneficiary snapshot</h3>
        <button class="btn view-ok" data-goto="#/v/beneficiary" type="button">Open register</button></div>
        <div id="exec-bene"></div></div></div>
      <div class="dw" data-w="birthdays" hidden><div class="card"><div class="card-head"><h3>Birthdays this week</h3>
        <button class="btn view-ok" data-goto="#/v/beneficiary/birthdays" type="button">Open Birthdays</button></div>
        <ul class="exec-list" id="exec-bdays"></ul></div></div>
      <div class="dw" data-w="quick" hidden><div class="card"><div class="card-head"><h3>Quick links</h3></div>
        <div class="ql-grid" id="exec-quick"></div></div></div>
    </div>
  </section>

  <section class="view hidden" id="view-journey">
    <div class="card" style="margin-bottom:16px;">
      <div class="card-head"><h3>Where this CPA is on the journey</h3>
        <button class="btn" id="edit-journey-btn" type="button">Check readiness</button></div>
      <p class="hint" id="journey-note" style="margin:2px 0 0;"></p>
    </div>
    <div class="journey" id="journey-list"></div>
  </section>

  <section class="view hidden" id="view-communication">
    <div id="comm-subtabs"></div>
    <div id="comm-body"></div>
  </section>

  <section class="view hidden" id="view-productivity">
    <div id="productivity-subtabs"></div>
    <div id="productivity-body"></div>
  </section>

  <section class="view hidden" id="view-profile">
    <div id="governance-subtabs"></div>
    <div id="governance-body"></div>
  </section>

  <section class="view hidden" id="view-score">
    <div class="split split-score">
      <div class="card" style="display:flex; flex-direction:column; align-items:center; justify-content:center;">
        <div id="score-gauge"></div>
        <div class="pill brand" id="score-band-pill" style="margin-top:10px;">Developing maturity band</div>
        <button class="btn view-ok" id="score-doc-btn" type="button" style="margin-top:12px;">Assessment doc</button>
      </div>
      <div class="card">
        <div class="card-head"><h3>The 100-point CPA360™ score</h3>
          <span class="hint">Most criteria auto-scan your registers live — add a document, verify a household, close
            a dispute, and its criterion updates on its own. Switch a criterion to manual only if you have a good
            reason the data doesn't capture.</span></div>
        <button class="btn view-ok" id="score-rescan-btn" type="button">Rescan now</button>
        <div class="domain-grid" id="score-domains"></div>
      </div>
    </div>
    <div class="section-title">Maturity Bands</div>
    <div class="table-wrap"><table>
      <thead><tr><th>Band</th><th>Score Range</th><th>What it Means</th></tr></thead>
      <tbody id="score-bands"></tbody>
    </table></div>
  </section>

  <section class="view hidden" id="view-actions">
    <div class="grid grid-4" id="actions-stats"></div>
    <div id="actions-toolbar" style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-top:18px; flex-wrap:wrap;">
      <div class="filter-row" id="actions-filters"></div>
      <span style="display:flex;gap:6px;">
        <button class="btn" id="import-actions-btn" type="button">Import CSV / Excel</button>
        <button class="btn primary" id="add-action-btn" type="button">+ Add action</button>
      </span>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Ref.</th><th>Category</th><th>Action</th><th>Owner</th><th>Due Date</th><th>Status</th><th aria-label="Row actions"></th></tr></thead>
      <tbody id="actions-body"></tbody>
    </table></div>
  </section>

  <section class="view hidden" id="view-masterfile">
    <div class="grid grid-4" id="masterfile-stats"></div>
    <div class="card-head" style="margin:20px 0 12px;"><h3 style="font-size:13px;">The 11 Master File categories</h3>
      <span style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn view-ok" id="mf-general-btn" type="button">General documents</button>
        <button class="btn" id="edit-masterfile-btn" type="button">Set completeness</button>
      </span>
    </div>
    <div class="doc-grid" id="masterfile-grid"></div>
  </section>

  <section class="view hidden" id="view-gallery">
    <div id="gallery-body"></div>
  </section>

  <section class="view hidden" id="view-beneficiary">
    <div id="beneficiary-subtabs"></div>
    <div id="beneficiary-body"></div>
  </section>

  <section class="view hidden" id="view-administration">
    <div id="administration-subtabs"></div>
    <div id="administration-body"></div>
  </section>

  <section class="view hidden" id="view-hr">
    <div id="hr-subtabs"></div>
    <div id="hr-body"></div>
  </section>

  <section class="view hidden" id="view-assets">
    <div id="assets-subtabs"></div>
    <div id="assets-body"></div>
  </section>

  <section class="view hidden" id="view-finance">
    <div id="finance-subtabs"></div>
    <div id="finance-body"></div>
  </section>

  <section class="view hidden" id="view-tenders">
    <div id="tenders-subtabs"></div>
    <div id="tenders-body"></div>
  </section>

  <section class="view hidden" id="view-projects">
    <div id="projects-subtabs"></div>
    <div id="projects-body"></div>
  </section>

  <section class="view hidden" id="view-impact">
    <div class="grid grid-5" id="impact-stats"></div>
    <div class="split split-impact" style="margin-top:14px;">
      <div class="card">
        <div class="card-head"><h3>Jobs Created (FTE) — by Year</h3><button class="btn" id="edit-jobs-btn" type="button">Manage</button></div>
        <div id="impact-bars"></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Land Under Active Production</h3><button class="btn" id="edit-impact-btn" type="button">Edit figures</button></div>
        <div style="padding-top:6px;">
          <div class="bar-row" style="grid-template-columns:1fr 90px;">
            <div class="progress"><span id="impact-land-bar" style="width:0%"></span></div>
            <div class="val" id="impact-land-val"></div>
          </div>
        </div>
        <p style="font-size:12px; color:var(--ink-2); margin-top:10px;" id="impact-land-note"></p>
      </div>
    </div>
  </section>
`;
