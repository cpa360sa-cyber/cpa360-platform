/* CPA360 — Tender Centre rules. A CPA is not an organ of state, so the PFMA / MFMA do not bind it, but funders and the
   Department expect public money to be spent the government way. These rules follow National Treasury supply-chain
   practice and the Preferential Procurement Regulations, 2022 (PPPFA):
     · the procurement method is set by value (petty cash / 3 quotes / formal quotations / competitive bid);
     · a tender moves through numbered stages (T01–T11) and cannot skip a committee step;
     · bids are evaluated in phases — administrative compliance, functionality (if used), then price + preference
       on the 80/20 or 90/10 system;
     · there is an objection period between award and contract.
   Everything is pure (data in, data / HTML out) so it is unit-tested. The thresholds are this CPA's policy defaults,
   modelled on Treasury practice — change them here if the CPA's own SCM policy says otherwise. */

/* ------------------------------------------------------------------ codes ---- */
export const STAGES = [
  { code: "T01", name: "Needs & requisition", who: "End-user / Secretary", what: "Need identified, quantities set and the budget line confirmed." },
  { code: "T02", name: "Specification (BSC)", who: "Bid Specification Committee", what: "Specification / terms of reference, returnable documents, evaluation criteria and preference goals approved." },
  { code: "T03", name: "Approved to advertise", who: "Chairperson / delegated official", what: "Tender pack approved; advert dates and closing date set." },
  { code: "T04", name: "Advertised", who: "Secretary", what: "Open for bids. Briefing session held if required. Enquiries answered in writing to all bidders." },
  { code: "T05", name: "Closed & opened", who: "Opening officials (2)", what: "Bids closed at the stated time and opened in public; bid opening register signed. Late bids are not considered." },
  { code: "T06", name: "Evaluation (BEC)", who: "Bid Evaluation Committee", what: "Phase 1 administrative compliance, phase 2 functionality, phase 3 price and preference points; evaluation report." },
  { code: "T07", name: "Adjudication (BAC)", who: "Bid Adjudication Committee", what: "Considers the evaluation report and resolves on the award." },
  { code: "T08", name: "Award & objection period", who: "Chairperson", what: "Successful and unsuccessful bidders notified; objection period runs before the contract is signed." },
  { code: "T09", name: "Contract / order", who: "Chairperson & supplier", what: "Contract or purchase order signed; tax compliance re-checked before signing." },
  { code: "T10", name: "Delivery & payment", who: "End-user / Treasurer", what: "Goods or services received (GRN), invoices checked against the contract, payments made." },
  { code: "T11", name: "Closed", who: "Secretary", what: "Contract completed; supplier performance recorded; file archived." },
];
export const CANCELLED = "X";
export const stageName = (code) => (code === CANCELLED ? "Cancelled" : (STAGES.find((s) => s.code === code) || {}).name || code);
export const stageIndex = (code) => STAGES.findIndex((s) => s.code === code);
export const nextStage = (code) => { const i = stageIndex(code); return i >= 0 && i < STAGES.length - 1 ? STAGES[i + 1].code : null; };

/* Procurement method by estimated value incl. VAT (National Treasury thresholds). */
export const METHODS = [
  { code: "PC", name: "Petty cash purchase", max: 2000, kind: "PC", committees: false, minQuotes: 1, minDays: 0 },
  { code: "RFQ", name: "Request for quotations — at least 3 written quotes", max: 30000, kind: "RFQ", committees: false, minQuotes: 3, minDays: 0 },
  { code: "FQ", name: "Formal written price quotations", max: 1000000, kind: "FQ", committees: true, minQuotes: 3, minDays: 7 },
  { code: "CB", name: "Competitive bidding — open tender", max: Infinity, kind: "BID", committees: true, minQuotes: 1, minDays: 21 },
];
export const methodFor = (value) => METHODS.find((m) => (+value || 0) <= m.max) || METHODS[METHODS.length - 1];
export const methodByCode = (code) => METHODS.find((m) => m.code === code) || null;
/* PPPFA: 80/20 up to R50 million, 90/10 above. */
export const PREF_SYSTEMS = { "80/20": { price: 80, pref: 20 }, "90/10": { price: 90, pref: 10 } };
export const prefSystemFor = (value) => ((+value || 0) <= 50000000 ? "80/20" : "90/10");
export const OBJECTION_DAYS = 14;
export const CATEGORIES = ["Goods", "Services", "Works"];
export const BRIEFINGS = ["None", "Non-compulsory", "Compulsory"];
export const TAX_STATUSES = ["Not checked", "Compliant", "Non-compliant"];
export const BID_OUTCOMES = ["Received", "Non-responsive", "Eliminated (functionality)", "Evaluated", "Recommended", "Awarded", "Unsuccessful", "Withdrawn"];

/* Returnable documents. Codes follow the National Treasury Standard Bidding Documents (SBD). */
export const RETURNABLES = [
  { code: "SBD1", label: "SBD 1 — Invitation to bid (completed and signed)", mandatory: true },
  { code: "SBD3.1", label: "SBD 3.1 — Pricing schedule (firm prices, goods)", mandatory: true, only: ["Goods"] },
  { code: "SBD3.3", label: "SBD 3.3 — Pricing schedule (professional services)", mandatory: true, only: ["Services"] },
  { code: "BOQ", label: "Bill of quantities / priced schedule (works)", mandatory: true, only: ["Works"] },
  { code: "SBD4", label: "SBD 4 — Bidder's disclosure (interests, past conduct, no collusion)", mandatory: true },
  { code: "SBD6.1", label: "SBD 6.1 — Preference points claim form (PPPFA 2022)", mandatory: false },
  { code: "CSD", label: "Central Supplier Database (CSD) registration report", mandatory: true },
  { code: "TCS", label: "SARS tax compliance status PIN", mandatory: true },
  { code: "CIPC", label: "Company registration documents (CIPC)", mandatory: true },
  { code: "ID", label: "Certified ID copies of directors / members", mandatory: true },
  { code: "BBBEE", label: "B-BBEE certificate or sworn affidavit (to claim preference points)", mandatory: false },
  { code: "COIDA", label: "COIDA letter of good standing", mandatory: false, only: ["Services", "Works"] },
  { code: "CIDB", label: "CIDB registration at the required grading", mandatory: true, only: ["Works"] },
  { code: "REF", label: "Reference letters from previous clients", mandatory: false },
];
export const defaultRequirements = (category) => RETURNABLES.filter((r) => !r.only || r.only.includes(category)).map(({ code, label, mandatory }) => ({ code, label, mandatory }));

/* Specific goals for preference points (PPR 2022 lets the buyer choose them; these are sensible defaults). */
export function defaultGoals(prefSystem = "80/20") {
  return prefSystem === "90/10"
    ? [{ name: "Black ownership of 51% or more", points: 5 }, { name: "Owned 51%+ by women, youth or people with disabilities", points: 3 }, { name: "Based in the local municipality / the CPA's community", points: 2 }]
    : [{ name: "Black ownership of 51% or more", points: 10 }, { name: "Owned 51%+ by women, youth or people with disabilities", points: 5 }, { name: "Based in the local municipality / the CPA's community", points: 5 }];
}

/* ----------------------------------------------------------- tender numbers ---- */
/* "Mashobotho CPA" → "MCPA"; "Kwezi Valley Communal Property Association" → "KVCPA". */
export function orgPrefix(name) {
  const words = String(name || "").replace(/[()]/g, " ").split(/\s+/).filter(Boolean);
  const stop = new Set(["cpa", "communal", "property", "association", "the", "of", "and", "trust"]);
  const core = words.filter((w) => !stop.has(w.toLowerCase())).map((w) => w[0].toUpperCase()).join("");
  return (core || "T") + "CPA";
}
/** Next number: PREFIX/KIND/YEAR/NNN — one series per kind (BID, FQ, RFQ, PC) per year. */
export function nextTenderNo(cpaName, methodCode, year, existing = []) {
  const kind = (methodByCode(methodCode) || METHODS[3]).kind, pre = `${orgPrefix(cpaName)}/${kind}/${year}/`;
  const max = existing.reduce((m, n) => (String(n).startsWith(pre) ? Math.max(m, parseInt(String(n).slice(pre.length), 10) || 0) : m), 0);
  return pre + String(max + 1).padStart(3, "0");
}

/* --------------------------------------------------------------- scoring ---- */
const r2 = (n) => Math.round(n * 100) / 100;
/** PPPFA price points: Ps = P × (1 − (Pt − Pmin) / Pmin), never below 0. */
export function pricePoints(price, minPrice, prefSystem = "80/20") {
  const P = (PREF_SYSTEMS[prefSystem] || PREF_SYSTEMS["80/20"]).price;
  if (!(price > 0) || !(minPrice > 0)) return 0;
  return Math.max(0, r2(P * (1 - (price - minPrice) / minPrice)));
}
/** Functionality as a percentage: each criterion is rated 0–5 and weighted. */
export function functionalityScore(criteria = [], ratings = {}) {
  const total = criteria.reduce((s, c) => s + (+c.weight || 0), 0);
  if (!total) return 0;
  return r2(criteria.reduce((s, c) => s + (+c.weight || 0) * Math.min(5, Math.max(0, +ratings[c.name] || 0)) / 5, 0) / total * 100);
}
/** Preference points: verified points per goal, each capped at that goal's maximum, total capped at 20 / 10. */
export function preferencePoints(goals = [], claimed = {}, prefSystem = "80/20") {
  const cap = (PREF_SYSTEMS[prefSystem] || PREF_SYSTEMS["80/20"]).pref;
  return r2(Math.min(cap, goals.reduce((s, g) => s + Math.min(+g.points || 0, Math.max(0, +claimed[g.name] || 0)), 0)));
}

/** Phase 1–3 evaluation. → { rows: [{ bid, responsive, reasons, func, pricePts, prefPts, total, rank }], ranked, recommended } */
export function evaluate(t, bids) {
  const sys = t.prefSystem || "80/20", threshold = +t.funcThreshold || 0, mandatory = (t.requirements || []).filter((r) => r.mandatory);
  const rows = bids.map((bid) => {
    const reasons = [];
    if (bid.outcome === "Withdrawn") reasons.push("Bid withdrawn");
    if (bid.late) reasons.push("Late bid — received after the closing time");
    if (bid.adminOk === false) reasons.push("Found non-compliant at administrative compliance");
    const missing = mandatory.filter((r) => !(bid.docs || {})[r.code]).map((r) => r.code);
    if (missing.length) reasons.push("Missing mandatory documents: " + missing.join(", "));
    if (!(+bid.price > 0)) reasons.push("No bid price");
    const func = threshold > 0 ? functionalityScore(t.funcCriteria, bid.funcScores) : null;
    const responsive = !reasons.length;
    const passedFunc = threshold > 0 ? func >= threshold : true;
    if (responsive && !passedFunc) reasons.push(`Functionality ${func}% is below the ${threshold}% threshold`);
    return { bid, responsive, passedFunc, reasons, func, pricePts: 0, prefPts: 0, total: 0, rank: null };
  });
  const inPlay = rows.filter((r) => r.responsive && r.passedFunc);
  const min = Math.min(...inPlay.map((r) => +r.bid.price));
  inPlay.forEach((r) => {
    r.pricePts = pricePoints(+r.bid.price, min, sys);
    r.prefPts = preferencePoints(t.goals, r.bid.goalPoints, sys);
    r.total = r2(r.pricePts + r.prefPts);
  });
  // highest total; ties go to the higher preference points, then the higher functionality score
  const ranked = [...inPlay].sort((a, b) => b.total - a.total || b.prefPts - a.prefPts || (b.func || 0) - (a.func || 0));
  ranked.forEach((r, i) => (r.rank = i + 1));
  return { rows, ranked, recommended: ranked[0] || null, minPrice: inPlay.length ? min : null };
}

/* ------------------------------------------------------------ stage gates ---- */
const DAY = 86400000;
const dayOf = (s) => (s ? new Date(String(s).slice(0, 10) + "T00:00:00") : null);
// local calendar date, not toISOString() — that is UTC and gives the previous day in South Africa before 02:00
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (iso, n) => { const d = dayOf(iso); if (!d) return ""; d.setDate(d.getDate() + n); return ymd(d); };
/** What still has to be done before the tender can move on from its current stage. → [] when it can. */
export function stageGate(t, bids = [], now = new Date()) {
  const m = methodByCode(t.method) || methodFor(t.estValue), need = [];
  const sysPref = (PREF_SYSTEMS[t.prefSystem] || PREF_SYSTEMS["80/20"]).pref;
  switch (t.stage) {
    case "T01":
      if (!String(t.title || "").trim()) need.push("Give the tender a title");
      if (!(+t.estValue > 0)) need.push("Enter the estimated value (incl. VAT)");
      if (!String(t.budgetCat || "").trim()) need.push("Confirm the budget line it will be paid from");
      break;
    case "T02": {
      if (String(t.scope || "").trim().length < 40) need.push("Write the specification / terms of reference");
      if (!(t.requirements || []).length) need.push("List the returnable documents");
      if (m.committees && !(t.bscRef && t.bscDate)) need.push("Record the Bid Specification Committee approval (reference and date)");
      if (+t.funcThreshold > 0) {
        const w = (t.funcCriteria || []).reduce((s, c) => s + (+c.weight || 0), 0);
        if (w !== 100) need.push(`Functionality weights must add up to 100 (now ${w})`);
      }
      const g = (t.goals || []).reduce((s, x) => s + (+x.points || 0), 0);
      if (g > sysPref) need.push(`Preference goals add up to ${g} — the ${t.prefSystem} system allows ${sysPref}`);
      break;
    }
    case "T03": {
      if (!t.advertisedOn) need.push("Set the advertisement date");
      if (!t.closingAt) need.push("Set the closing date and time");
      if (t.advertisedOn && t.closingAt) {
        const days = Math.floor((dayOf(String(t.closingAt).slice(0, 10)) - dayOf(t.advertisedOn)) / DAY);
        if (days < m.minDays) need.push(`${m.code === "CB" ? "An open tender" : "Formal quotations"} must be advertised for at least ${m.minDays} days (now ${days})`);
      }
      if (t.briefing === "Compulsory" && !t.briefingAt) need.push("Set the date of the compulsory briefing session");
      if (t.briefingAt && t.closingAt && new Date(t.briefingAt) >= new Date(t.closingAt)) need.push("The briefing session must be before the closing date");
      break;
    }
    case "T04":
      if (!t.closingAt) need.push("Set the closing date and time");
      else if (now < new Date(t.closingAt)) need.push(`Bids close on ${new Date(t.closingAt).toLocaleString("en-ZA", { dateStyle: "medium", timeStyle: "short" })} — it can't be opened before then`);
      break;
    case "T05":
      if (!bids.length) need.push("Record the bids received (or cancel the tender if none came in)");
      else if (bids.length < m.minQuotes) need.push(`At least ${m.minQuotes} quotations are required (${bids.length} received) — record the reason in the notes, or re-advertise`);
      break;
    case "T06": {
      const open = bids.filter((b) => b.outcome !== "Withdrawn");
      if (open.some((b) => b.adminOk == null)) need.push("Finish administrative compliance for every bid");
      if (+t.funcThreshold > 0 && open.some((b) => b.adminOk && !Object.keys(b.funcScores || {}).length)) need.push("Score functionality for every compliant bid");
      if (m.committees && !t.becDate) need.push("Record the date of the Bid Evaluation Committee report");
      if (!evaluate(t, bids).ranked.length) need.push("No bid is responsive — the tender has to be cancelled and re-advertised");
      break;
    }
    case "T07": {
      if (m.committees && !(t.bacRef && t.bacDate)) need.push("Record the Bid Adjudication Committee resolution (reference and date)");
      const ev = evaluate(t, bids), win = ev.ranked.find((r) => r.bid._id === t.awardBidId);
      if (!t.awardBidId) need.push("Choose the bidder to award to");
      else if (!win) need.push("The award must go to a responsive, ranked bid");
      else if (win.rank !== 1 && !String(t.notes || "").trim()) need.push("Awarding to a bidder who did not score highest needs reasons in the notes (objective criteria)");
      if (!t.awardDate) need.push("Set the award date");
      if (!(+t.awardValue > 0)) need.push("Enter the award value");
      break;
    }
    case "T08": {
      const ends = t.objectionEnds || addDays(t.awardDate, OBJECTION_DAYS);
      if (!t.awardDate) need.push("Set the award date");
      else if (now < dayOf(addDays(ends, 1))) need.push(`The objection period runs until ${ends}`);
      const win = bids.find((b) => b._id === t.awardBidId);
      if (win && win.taxStatus !== "Compliant") need.push("Confirm the winning bidder's tax compliance status before signing");
      if (!t.contractRef) need.push("Record the contract / order number");
      if (!t.contractStart) need.push("Set the contract start date");
      break;
    }
    case "T09":
      if (!t.contractStart) need.push("Set the contract start date");
      break;
    case "T10":
      if (!String(t.delivery || "").trim()) need.push("Note how delivery was completed (GRN numbers, final payment)");
      break;
    default:
      break;
  }
  return need;
}

/* -------------------------------------------------------------- templates ---- */
export const TEMPLATES = [
  {
    id: "pecan",
    label: "Pecan nut trees — supply and delivery",
    tender: {
      title: "Supply and delivery of grafted pecan nut trees",
      category: "Goods",
      commodity: "Nursery stock — grafted pecan nut trees (Carya illinoinensis)",
      scope: "Supply and deliver [number] grafted pecan nut trees to the CPA's orchard site at [farm / portion].\n\n"
        + "• Cultivars and pollinator mix: [e.g. Wichita, Choctaw, Pawnee — as set out in the orchard plan], in the ratio [x:y].\n"
        + "• Trees grafted on seedling rootstock, at least [height] tall and [stem diameter] at the graft, in [bag size] nursery bags.\n"
        + "• Trees must come from a nursery registered under the Plant Improvement Act, 1976, be true to type, and free of pests and diseases.\n"
        + "• Delivery in [number] batches to match the planting programme, between [month] and [month]. The supplier offloads at the site.\n"
        + "• Replacement of any tree that dies within [number] months of planting through the supplier's fault, at no cost.\n"
        + "• Prices must include VAT, packaging and delivery to site.",
      delivery: "Deliver in batches to the orchard site; each batch inspected and counted against the delivery note before acceptance.",
      funcThreshold: 70,
      funcCriteria: [
        { name: "Experience supplying orchard trees (reference letters, similar contracts)", weight: 30 },
        { name: "Nursery capacity and quality of stock (cultivars, grafting, tree size)", weight: 30 },
        { name: "Delivery plan matched to the planting programme", weight: 20 },
        { name: "Replacement guarantee and after-sales support", weight: 20 },
      ],
      extraRequirements: [
        { code: "NURSERY", label: "Nursery registration certificate (Plant Improvement Act 53 of 1976)", mandatory: true },
        { code: "HEALTH", label: "Plant health / pest-free status of the nursery stock", mandatory: true },
        { code: "CULTIVAR", label: "Cultivar list with tree specifications and photos of the stock", mandatory: false },
      ],
    },
  },
  {
    id: "irrigation",
    label: "Irrigation system — supply and installation (works)",
    tender: {
      title: "Supply and installation of an orchard irrigation system",
      category: "Works",
      commodity: "Irrigation — design, supply and installation",
      scope: "Design, supply, install and commission a [micro / drip] irrigation system for [hectares] ha of orchard at [farm / portion], "
        + "including pump station, filtration, mainline, submains, laterals and emitters, with as-built drawings and operator training.",
      delivery: "Practical completion within [number] weeks of site handover; 12-month defects liability period.",
      funcThreshold: 70,
      funcCriteria: [
        { name: "Experience with similar irrigation installations", weight: 35 },
        { name: "Design and methodology", weight: 30 },
        { name: "Qualified personnel and equipment", weight: 20 },
        { name: "Programme of works", weight: 15 },
      ],
      extraRequirements: [{ code: "SABI", label: "Proof of SABI (South African Irrigation Institute) accreditation of the designer", mandatory: false }],
    },
  },
  {
    id: "services",
    label: "Professional services (e.g. business plan, audit)",
    tender: {
      title: "Appointment of a service provider for [service]",
      category: "Services",
      commodity: "Professional services",
      scope: "Terms of reference: background, objectives, deliverables, timeframes, reporting, and the expertise required.",
      delivery: "Deliverables and payment milestones as set out in the terms of reference.",
      funcThreshold: 70,
      funcCriteria: [
        { name: "Relevant experience of the firm", weight: 30 },
        { name: "Qualifications and experience of key personnel", weight: 30 },
        { name: "Methodology and work plan", weight: 40 },
      ],
      extraRequirements: [],
    },
  },
];

/** A new tender, optionally from a template. */
export function newTender({ cpaName = "", template = null, estValue = "", year = new Date().getFullYear(), existingNos = [] } = {}) {
  const tp = (TEMPLATES.find((x) => x.id === template) || {}).tender || {};
  const category = tp.category || "Goods", m = methodFor(estValue), sys = prefSystemFor(estValue);
  return {
    no: nextTenderNo(cpaName, m.code, year, existingNos), title: tp.title || "", scope: tp.scope || "", category, commodity: tp.commodity || "",
    budgetCat: "", estValue, method: m.code, prefSystem: sys, funcThreshold: tp.funcThreshold || 0, briefing: "None", briefingAt: "", briefingVenue: "",
    advertisedOn: "", advertMedia: "", closingAt: "", closingVenue: "", validityDays: 90, stage: "T01",
    bscRef: "", bscDate: "", becDate: "", bacRef: "", bacDate: "", awardBidId: "", awardValue: "", awardDate: "", objectionEnds: "",
    poRef: "", contractRef: "", contractStart: "", contractEnd: "", delivery: tp.delivery || "", enquiries: "",
    requirements: [...defaultRequirements(category), ...(tp.extraRequirements || [])],
    funcCriteria: (tp.funcCriteria || []).map((c) => ({ ...c })), goals: defaultGoals(sys), activity: [], notes: "",
  };
}

/* ------------------------------------------------------------- documents ---- */
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => (n === "" || n == null ? "—" : "R " + (+n).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const when = (s) => (s ? new Date(s).toLocaleString("en-ZA", { dateStyle: "long", timeStyle: "short" }) : "—");
const day = (s) => (s ? new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString("en-ZA", { dateStyle: "long" }) : "—");
const nl = (s) => esc(s).replace(/\n/g, "<br>");

function shell(title, body, cpa = {}) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  body{font:11pt/1.45 Arial,Helvetica,sans-serif;color:#111;margin:0;background:#f3f4f6}
  .page{background:#fff;max-width:780px;margin:18px auto;padding:34px 42px;box-shadow:0 1px 4px rgba(0,0,0,.12)}
  h1{font-size:17pt;margin:4px 0 2px} h2{font-size:12pt;margin:18px 0 6px;color:#1f3a5f;border-bottom:1.5px solid #1f3a5f;padding-bottom:3px}
  .cpa{font-weight:700;color:#1f3a5f;font-size:12pt} .muted{color:#555} .ref{font-family:Consolas,monospace}
  table{border-collapse:collapse;width:100%;margin:6px 0} th,td{border:1px solid #bbb;padding:5px 7px;text-align:left;vertical-align:top;font-size:10pt}
  th{background:#eef1f6} td.n{text-align:right;font-variant-numeric:tabular-nums} .kv td:first-child{width:34%;background:#f7f8fa;font-weight:600}
  .sig{display:flex;gap:30px;margin-top:34px} .sig div{flex:1;border-top:1px solid #333;padding-top:4px;font-size:9.5pt}
  .bar{max-width:780px;margin:12px auto 0;text-align:right} .bar button{font:inherit;padding:7px 14px}
  @media print{body{background:#fff}.page{box-shadow:none;margin:0;max-width:none;padding:0}.bar{display:none}}
  </style></head><body><div class="bar"><button onclick="window.print()">Print / Save as PDF</button></div><div class="page">
  <div class="cpa">${esc(cpa.name || "")}</div>${cpa.reg ? `<div class="muted">Registration no. ${esc(cpa.reg)}</div>` : ""}${body}</div></body></html>`;
}

/** The advert / tender notice. */
export function tenderNoticeHtml(t, cpa = {}) {
  const m = methodByCode(t.method) || methodFor(t.estValue), sys = PREF_SYSTEMS[t.prefSystem] || PREF_SYSTEMS["80/20"];
  const mand = (t.requirements || []).filter((r) => r.mandatory), opt = (t.requirements || []).filter((r) => !r.mandatory);
  return shell(`Tender notice ${t.no}`, `
  <h1>${m.code === "CB" ? "INVITATION TO BID" : "REQUEST FOR QUOTATIONS"}</h1>
  <table class="kv"><tr><td>Bid number</td><td class="ref">${esc(t.no)}</td></tr>
  <tr><td>Description</td><td><b>${esc(t.title)}</b></td></tr>
  <tr><td>Category</td><td>${esc(t.category)}${t.commodity ? " — " + esc(t.commodity) : ""}</td></tr>
  <tr><td>Procurement method</td><td>${esc(m.name)}</td></tr>
  <tr><td>Closing date and time</td><td><b>${esc(when(t.closingAt))}</b></td></tr>
  <tr><td>Where to deliver bids</td><td>${nl(t.closingVenue || "As stated in the bid documents")}</td></tr>
  <tr><td>Briefing session</td><td>${t.briefing === "None" ? "None" : `${esc(t.briefing)} — ${esc(when(t.briefingAt))}${t.briefingVenue ? ", " + esc(t.briefingVenue) : ""}`}</td></tr>
  <tr><td>Bid validity</td><td>${esc(t.validityDays)} days after the closing date</td></tr>
  <tr><td>Enquiries</td><td>${nl(t.enquiries || "—")}</td></tr></table>
  <h2>Scope</h2><p>${nl(t.scope)}</p>
  ${t.delivery ? `<h2>Delivery / performance</h2><p>${nl(t.delivery)}</p>` : ""}
  <h2>Evaluation</h2>
  <p>Bids are evaluated in phases: <b>(1)</b> administrative compliance — a bid without every mandatory document is not considered;
  ${+t.funcThreshold > 0 ? `<b>(2)</b> functionality — a bid scoring below <b>${esc(t.funcThreshold)}%</b> is not considered further;` : ""}
  <b>(${+t.funcThreshold > 0 ? 3 : 2})</b> price and preference on the <b>${esc(t.prefSystem)}</b> preference point system
  (Preferential Procurement Policy Framework Act, 2000 and Regulations, 2022): ${sys.price} points for price and ${sys.pref} points for specific goals.</p>
  ${+t.funcThreshold > 0 ? `<table><tr><th>Functionality criterion</th><th style="width:90px">Weight</th></tr>${(t.funcCriteria || []).map((c) => `<tr><td>${esc(c.name)}</td><td class="n">${esc(c.weight)}</td></tr>`).join("")}</table>` : ""}
  ${(t.goals || []).length ? `<table><tr><th>Specific goal (claim on SBD 6.1 with proof)</th><th style="width:90px">Points</th></tr>${t.goals.map((g) => `<tr><td>${esc(g.name)}</td><td class="n">${esc(g.points)}</td></tr>`).join("")}</table>` : ""}
  <h2>Documents to submit</h2>
  <p><b>Mandatory</b> (bids without these will be disqualified):</p><ol>${mand.map((r) => `<li>${esc(r.label)}</li>`).join("")}</ol>
  ${opt.length ? `<p><b>Also requested:</b></p><ol>${opt.map((r) => `<li>${esc(r.label)}</li>`).join("")}</ol>` : ""}
  <h2>Conditions</h2><ul>
  <li>Bidders must be registered on National Treasury's Central Supplier Database (CSD) and be tax compliant.</li>
  <li>Late bids, and bids sent by e-mail or fax unless allowed in the bid documents, will not be accepted.</li>
  <li>Bids will be opened in public immediately after the closing time.</li>
  <li>${esc(cpa.name || "The CPA")} does not bind itself to accept the lowest or any bid, and may cancel the bid if the requirements of the Regulations are met.</li>
  <li>Any attempt to influence the evaluation, or collusion between bidders, will disqualify the bid.</li></ul>`, cpa);
}

/** The bid opening register — read out and signed at the public opening. */
export function openingRegisterHtml(t, bids, cpa = {}) {
  return shell(`Bid opening register ${t.no}`, `
  <h1>BID OPENING REGISTER</h1>
  <table class="kv"><tr><td>Bid number</td><td class="ref">${esc(t.no)}</td></tr><tr><td>Description</td><td>${esc(t.title)}</td></tr>
  <tr><td>Closing date and time</td><td>${esc(when(t.closingAt))}</td></tr></table>
  <table><tr><th style="width:30px">No.</th><th>Bidder</th><th>CSD no.</th><th>Received</th><th style="width:120px">Bid price (incl. VAT)</th><th style="width:70px">Late?</th></tr>
  ${bids.map((b, i) => `<tr><td>${i + 1}</td><td>${esc(b.bidder)}</td><td class="ref">${esc(b.csd || "—")}</td><td>${esc(when(b.receivedAt))}</td><td class="n">${money(b.price)}</td><td>${b.late ? "LATE" : "No"}</td></tr>`).join("")
    || `<tr><td colspan="6">No bids received.</td></tr>`}</table>
  <p class="muted">Bid prices are read out as written on the pricing schedule. Reading out a price does not mean that the bid is responsive.</p>
  <div class="sig"><div>Opening official 1 — name &amp; signature</div><div>Opening official 2 — name &amp; signature</div><div>Date</div></div>`, cpa);
}

/** The Bid Evaluation Committee's report. */
export function evaluationReportHtml(t, bids, cpa = {}) {
  const ev = evaluate(t, bids), sys = PREF_SYSTEMS[t.prefSystem] || PREF_SYSTEMS["80/20"], threshold = +t.funcThreshold || 0;
  const rec = ev.recommended;
  return shell(`Evaluation report ${t.no}`, `
  <h1>BID EVALUATION REPORT</h1>
  <table class="kv"><tr><td>Bid number</td><td class="ref">${esc(t.no)}</td></tr><tr><td>Description</td><td>${esc(t.title)}</td></tr>
  <tr><td>Estimated value</td><td>${money(t.estValue)}</td></tr><tr><td>Preference point system</td><td>${esc(t.prefSystem)} (${sys.price} price / ${sys.pref} specific goals)</td></tr>
  <tr><td>Bids received</td><td>${bids.length}</td></tr></table>
  <h2>Phase 1 — Administrative compliance</h2>
  <table><tr><th>Bidder</th><th>Result</th><th>Reasons</th></tr>${ev.rows.map((r) => `<tr><td>${esc(r.bid.bidder)}</td><td>${r.responsive ? "Responsive" : "<b>Non-responsive</b>"}</td><td>${esc(r.reasons.filter((x) => !/^Functionality/.test(x)).join("; ") || "—")}</td></tr>`).join("")}</table>
  ${threshold > 0 ? `<h2>Phase 2 — Functionality (threshold ${threshold}%)</h2>
  <table><tr><th>Bidder</th>${(t.funcCriteria || []).map((c) => `<th>${esc(c.name)} (${esc(c.weight)})</th>`).join("")}<th>Score</th><th>Result</th></tr>
  ${ev.rows.filter((r) => r.responsive).map((r) => `<tr><td>${esc(r.bid.bidder)}</td>${(t.funcCriteria || []).map((c) => `<td class="n">${esc((r.bid.funcScores || {})[c.name] ?? "—")}/5</td>`).join("")}<td class="n">${r.func}%</td><td>${r.passedFunc ? "Proceeds" : "<b>Eliminated</b>"}</td></tr>`).join("")}</table>` : ""}
  <h2>Phase ${threshold > 0 ? 3 : 2} — Price and preference</h2>
  <p class="muted">Price points: Ps = ${sys.price} × (1 − (Pt − Pmin) ÷ Pmin), where Pmin is the lowest acceptable bid${ev.minPrice ? ` (${money(ev.minPrice)})` : ""}.</p>
  <table><tr><th>Rank</th><th>Bidder</th><th>Bid price</th><th>Price points</th><th>Preference points</th><th>Total</th></tr>
  ${ev.ranked.map((r) => `<tr><td>${r.rank}</td><td>${esc(r.bid.bidder)}</td><td class="n">${money(r.bid.price)}</td><td class="n">${r.pricePts.toFixed(2)}</td><td class="n">${r.prefPts.toFixed(2)}</td><td class="n"><b>${r.total.toFixed(2)}</b></td></tr>`).join("") || `<tr><td colspan="6">No bid reached this phase.</td></tr>`}</table>
  <h2>Recommendation</h2>
  <p>${rec ? `The Bid Evaluation Committee recommends that bid <b class="ref">${esc(t.no)}</b> be awarded to <b>${esc(rec.bid.bidder)}</b> for <b>${money(rec.bid.price)}</b> (incl. VAT), having scored the highest total of <b>${rec.total.toFixed(2)}</b> points, subject to the bidder being tax compliant on the CSD at the time of award.`
    : "No bid is responsive. The committee recommends that the bid be cancelled and re-advertised."}</p>
  <div class="sig"><div>BEC Chairperson — name &amp; signature</div><div>BEC Member — name &amp; signature</div><div>BEC Member — name &amp; signature</div></div>
  <div class="sig"><div>Date of the BEC meeting: ${esc(day(t.becDate))}</div><div></div><div></div></div>`, cpa);
}

/* ------------------------------------------------- purchase order & contract ---- */
/* Default numbers hang off the tender number, so the paper trail reads back to the tender. */
export const defaultRefs = (t) => ({ po: `${t.no}/PO`, contract: `${t.no}/C` });
/* National Treasury contract forms: SBD 7.1 (goods), 7.2 (services); works use a form of agreement. */
export const CONTRACT_FORMS = {
  Goods: { code: "SBD 7.1", title: "Contract form — purchase of goods" },
  Services: { code: "SBD 7.2", title: "Contract form — rendering of services" },
  Works: { code: "Form of agreement", title: "Form of agreement — construction works" },
};
export const VAT_RATE = 0.15;
export const vatSplit = (incl) => { const v = +incl || 0, excl = r2(v / (1 + VAT_RATE)); return { excl, vat: r2(v - excl), incl: r2(v) }; };

function supplierBlock(bid) {
  return `<table class="kv"><tr><td>Supplier</td><td><b>${esc(bid.bidder)}</b></td></tr>
  <tr><td>CSD supplier number</td><td class="ref">${esc(bid.csd || "—")}</td></tr>
  <tr><td>Company registration (CIPC)</td><td class="ref">${esc(bid.cipc || "—")}</td></tr>
  <tr><td>Tax compliance status PIN</td><td class="ref">${esc(bid.taxPin || "—")} (${esc(bid.taxStatus || "Not checked")})</td></tr>
  <tr><td>B-BBEE status</td><td>${esc(bid.bbbee || "—")}</td></tr>
  <tr><td>Contact / address</td><td>${nl(bid.contact || "—")}</td></tr></table>`;
}

/** Official purchase order — the commitment the supplier delivers and invoices against. */
export function purchaseOrderHtml(t, bid, cpa = {}, signers = {}) {
  const po = t.poRef || defaultRefs(t).po, v = vatSplit(t.awardValue);
  return shell(`Purchase order ${po}`, `
  <h1>OFFICIAL PURCHASE ORDER</h1>
  <table class="kv"><tr><td>Order number</td><td class="ref"><b>${esc(po)}</b></td></tr>
  <tr><td>Order date</td><td>${esc(day(t.contractStart || t.awardDate))}</td></tr>
  <tr><td>Tender / quotation</td><td class="ref">${esc(t.no)}</td></tr>
  <tr><td>Contract number</td><td class="ref">${esc(t.contractRef || defaultRefs(t).contract)}</td></tr>
  <tr><td>Budget line</td><td>${esc(t.budgetCat || "—")}</td></tr>
  <tr><td>Award</td><td>${esc(t.bacRef ? `BAC resolution ${t.bacRef}` : "Delegated approval")}, ${esc(day(t.awardDate))}</td></tr></table>
  <h2>Supplier</h2>${supplierBlock(bid)}
  <h2>Order</h2>
  <table><tr><th style="width:30px">No.</th><th>Description</th><th style="width:130px">Amount</th></tr>
  <tr><td>1</td><td><b>${esc(t.title)}</b>${t.commodity ? `<br><span class="muted">${esc(t.commodity)}</span>` : ""}<br>
    <span class="muted">Quantities, specifications and unit prices as in the specification of bid ${esc(t.no)} and the supplier's pricing schedule, which form part of this order.</span></td>
    <td class="n">${money(v.excl)}</td></tr>
  <tr><td></td><td style="text-align:right">VAT (${VAT_RATE * 100}%)</td><td class="n">${money(v.vat)}</td></tr>
  <tr><td></td><td style="text-align:right"><b>Total (incl. VAT)</b></td><td class="n"><b>${money(v.incl)}</b></td></tr></table>
  <h2>Delivery</h2><p>${nl(t.delivery || "As set out in the specification.")}</p>
  <h2>Conditions</h2><ol>
  <li>This order is issued under bid ${esc(t.no)} and the National Treasury General Conditions of Contract, with the special conditions in the bid documents.</li>
  <li>Quote the order number <b>${esc(po)}</b> on every delivery note and tax invoice. Invoices without it will be returned.</li>
  <li>Goods are only accepted once counted and inspected and a goods received note (GRN) is signed by the CPA. Goods that do not meet the specification will be returned at the supplier's cost.</li>
  <li>Payment within 30 days of a valid tax invoice and signed GRN, by EFT to the bank account verified on the CSD.</li>
  <li>The order value may not be exceeded, and no variation is valid unless approved in writing by the CPA.</li></ol>
  <div class="sig"><div>${esc(signers.chair || "Chairperson")}<br>Chairperson — authorised by</div><div>${esc(signers.treasurer || "Treasurer")}<br>Treasurer</div><div>Date</div></div>
  <div class="sig"><div>Order accepted for the supplier — name and signature</div><div>Date</div></div>`, cpa);
}

/** The contract, in the shape of the SBD 7.1 / 7.2 contract forms: the bidder's offer (part 1) and the CPA's acceptance (part 2). */
export function contractHtml(t, bid, cpa = {}, signers = {}) {
  const form = CONTRACT_FORMS[t.category] || CONTRACT_FORMS.Goods, ref = t.contractRef || defaultRefs(t).contract, v = vatSplit(t.awardValue);
  const verb = t.category === "Services" ? "render the services" : t.category === "Works" ? "execute and complete the works" : "supply the goods";
  return shell(`${form.code} ${ref}`, `
  <h1>${esc(form.title.toUpperCase())}</h1><div class="muted">${esc(form.code)} · Contract number <span class="ref">${esc(ref)}</span> · Bid <span class="ref">${esc(t.no)}</span></div>
  <p class="muted">This form must be completed in duplicate by the successful bidder (part 1) and the CPA (part 2). Each keeps one signed original.</p>
  <h2>Part 1 — To be filled in by the bidder</h2>
  <p>1. I, the undersigned, for and on behalf of <b>${esc(bid.bidder)}</b>, hereby undertake to ${verb} described in bid <b>${esc(t.no)}</b>
  (<i>${esc(t.title)}</i>) in accordance with the requirements and specifications stipulated in that bid, at the price quoted:
  <b>${money(v.incl)}</b> including VAT (${money(v.excl)} excluding VAT).</p>
  <p>2. The following documents form and are part of this contract:</p><ol type="a">
  <li>Invitation to bid (SBD 1)</li><li>Specification / terms of reference</li><li>Pricing schedule submitted with the bid</li>
  <li>Bidder's disclosure (SBD 4) and preference points claim form (SBD 6.1)</li><li>National Treasury General Conditions of Contract</li>
  <li>Special conditions of contract in the bid documents</li><li>Letter of award dated ${esc(day(t.awardDate))}</li></ol>
  <p>3. I confirm that I have satisfied myself as to the correctness and validity of my bid, that the price covers all my obligations, and that I accept full responsibility for the proper fulfilment of the obligations and conditions of this contract.</p>
  <p>4. I confirm that I am duly authorised to sign this contract.</p>
  ${supplierBlock(bid)}
  <div class="sig"><div>Name and signature — for the bidder</div><div>Capacity</div><div>Date</div></div>
  <div class="sig"><div>Witness 1</div><div>Witness 2</div><div>Place</div></div>
  <h2>Part 2 — To be filled in by the CPA</h2>
  <p>1. I, <b>${esc(signers.chair || "the Chairperson")}</b>, in my capacity as Chairperson of <b>${esc(cpa.name || "the CPA")}</b>, accept the bid of <b>${esc(bid.bidder)}</b> under bid <b>${esc(t.no)}</b>${t.bacRef ? ` as resolved by the Bid Adjudication Committee (resolution ${esc(t.bacRef)}, ${esc(day(t.bacDate))})` : ""}.</p>
  <table><tr><th>Description</th><th style="width:120px">Price (incl. VAT)</th><th style="width:140px">Contract period</th><th>Delivery / performance</th></tr>
  <tr><td>${esc(t.title)}</td><td class="n">${money(v.incl)}</td><td>${esc(day(t.contractStart))}${t.contractEnd ? ` to ${esc(day(t.contractEnd))}` : ""}</td><td>${nl(t.delivery || "As in the specification")}</td></tr></table>
  <p>2. Purchase order number: <span class="ref">${esc(t.poRef || defaultRefs(t).po)}</span>. Payment within 30 days of a valid tax invoice and proof of delivery / completion.</p>
  <p>3. I confirm that I am duly authorised to sign this contract.</p>
  <div class="sig"><div>${esc(signers.chair || "Chairperson")}<br>Chairperson — signature</div><div>${esc(signers.secretary || "Secretary")}<br>Secretary — signature</div><div>Date</div></div>
  <div class="sig"><div>Witness 1</div><div>Witness 2</div><div>Place</div></div>`, cpa);
}

/** The rows the award adds to Finance's registers — only the ones that aren't there yet (matched by reference / name),
    so it is safe to run more than once. Row shapes follow repo.js: PO, contract and supplier registers. */
export function financeEntries(t, bid, fin = {}) {
  const refs = defaultRefs(t), po = t.poRef || refs.po, con = t.contractRef || refs.contract, start = t.contractStart || t.awardDate || "";
  const has = (arr, i, v) => (arr || []).some((r) => String(r[i] || "").trim().toLowerCase() === String(v).trim().toLowerCase());
  const what = `${t.title} — tender ${t.no}`, form = CONTRACT_FORMS[t.category] || CONTRACT_FORMS.Goods;
  return {
    po: has(fin.pos, 0, po) ? null : [po, start, bid.bidder, what, +t.awardValue || 0, t.no, "Open"],
    contract: has(fin.contracts, 0, con) ? null : [con, bid.bidder, what, `${form.code} — ${form.title.replace(/^Contract form — |^Form of agreement — /, "")}`,
      start, t.contractEnd || "", +t.awardValue || 0, "", "Active", `Awarded under tender ${t.no}${t.bacRef ? `; BAC resolution ${t.bacRef}` : ""}; PO ${po}.`],
    supplier: has(fin.suppliers, 0, bid.bidder) ? null : [bid.bidder, t.commodity || t.category, String(bid.contact || "").split("\n")[0], bid.cipc || "",
      bid.taxStatus === "Compliant" ? "Valid" : "None", bid.bbbee || "", "Active"],
  };
}

/** Letter of award to the successful bidder. */
export function awardLetterHtml(t, bid, cpa = {}, signers = {}) {
  return shell(`Letter of award ${t.no}`, `
  <p style="margin-top:22px">${esc(day(t.awardDate))}</p>
  <p><b>${esc(bid.bidder)}</b>${bid.contact ? `<br>${nl(bid.contact)}` : ""}</p>
  <p><b>BID ${esc(t.no)}: ${esc(String(t.title).toUpperCase())}</b></p>
  <p>We are pleased to inform you that your bid has been accepted. ${esc(cpa.name || "The CPA")} awards bid <span class="ref">${esc(t.no)}</span> to you for an amount of <b>${money(t.awardValue)}</b> (including VAT), on the terms set out in the bid documents and your bid.</p>
  <p>This award is subject to (a) the objection period, which ends on <b>${esc(day(t.objectionEnds || addDays(t.awardDate, OBJECTION_DAYS)))}</b>, (b) your tax compliance status remaining compliant on the Central Supplier Database, and (c) the signing of the contract / order${t.contractRef ? ` (${esc(t.contractRef)})` : ""}. No goods may be delivered or work started before the contract is signed.</p>
  ${t.delivery ? `<p><b>Delivery / performance:</b> ${nl(t.delivery)}</p>` : ""}
  <p>Please confirm your acceptance in writing within seven (7) days of the date of this letter.</p>
  <p>Yours faithfully</p>
  <div class="sig"><div>${esc(signers.chair || "Chairperson")}<br>Chairperson</div><div>Accepted for the bidder — name, signature and date</div></div>`, cpa);
}
