/* CPA360 — whole-CPA Report Generator (Governance → Gov. Reports).
   Builds a formal report on the Association as a whole, for a chosen period, from the CPA's own registers:
     · Secretariat Report   — the Secretary's factual account: meetings, resolutions, membership register,
                              statutory compliance, administration, land & permits, HR, financial administration,
                              matters for noting / decision, with registers as annexures.
     · Chairperson's Report — the Chairperson's strategic account: message, highlights, governance & leadership,
                              members, land & economic development, financial stewardship, impact, partnerships,
                              challenges, priorities, requests for support, appreciation.
     · Annual Report        — both, with an executive summary, for the Minister / the Department, the AGM or funders.
   Every number is computed from the platform's data for the period; the narrative paragraphs are drafted from the same
   numbers and can be rewritten before printing. Drafts are saved (cpa_reports); an issued report is stored exactly as
   issued so it can be reproduced later even after the registers change. Output: print / PDF, and Word (.doc).
   Everything the dashboard owns comes in through `x` (see reportCtx() in dashboard.js). */
import { P as PM, shownStage as permitStage } from "./permits.js";

const STYLES = {
  secretariat: { label: "Secretariat Report", by: "Prepared by the Secretariat", short: "Secretariat",
    blurb: "The Secretary's factual report: meetings, resolutions, the membership register, compliance, administration and registers as annexures." },
  chairperson: { label: "Chairperson's Report", by: "Presented by the Chairperson on behalf of the Executive Committee", short: "Chairperson",
    blurb: "The Chairperson's strategic report: highlights, leadership, land & development, finances, impact, challenges and the way forward." },
  annual: { label: "Annual Report", by: "Presented by the Executive Committee", short: "Annual",
    blurb: "The complete report: executive summary, Chairperson's message, Secretariat report, finances, compliance and annexures." },
};
const DEPT = "Department of Land Reform and Rural Development";
const AUDIENCES = {
  department: { label: "The Minister / the Department", to: `The Honourable Minister of Land Reform and Rural Development\nthrough the Director-General and the Registrar of Communal Property Associations\n${DEPT}`, salute: "Honourable Minister" },
  members: { label: "Members (AGM / general meeting)", to: "The Members of the Association\nAnnual General Meeting", salute: "Fellow members" },
  exco: { label: "The Executive Committee", to: "The Executive Committee", salute: "Members of the Executive Committee" },
  funders: { label: "Partners & funders", to: "Partners, funders and stakeholders", salute: "Valued partners" },
};
/* section catalogue: key → [title, styles it belongs to by default] */
const SECTIONS = [
  ["summary", "Executive summary", ["annual"]],
  ["message", "Message from the Chairperson", ["chairperson", "annual"]],
  ["highlights", "Highlights of the period", ["chairperson", "annual"]],
  ["intro", "Purpose and scope of the report", ["secretariat"]],
  ["governance", "Governance, leadership and meetings", ["secretariat", "chairperson", "annual"]],
  ["resolutions", "Resolutions and their implementation", ["secretariat", "annual"]],
  ["members", "Membership and the register of members", ["secretariat", "chairperson", "annual"]],
  ["compliance", "Statutory compliance (CPA Act)", ["secretariat", "annual"]],
  ["admin", "Administration and correspondence", ["secretariat", "annual"]],
  ["land", "Land, assets and natural-resource permits", ["secretariat", "chairperson", "annual"]],
  ["economic", "Economic development and projects", ["chairperson", "annual"]],
  ["finance", "Financial stewardship", ["secretariat", "chairperson", "annual"]],
  ["hr", "Human resources", ["secretariat", "annual"]],
  ["impact", "Socio-economic impact", ["chairperson", "annual"]],
  ["partners", "Partnerships and stakeholder relations", ["chairperson", "annual"]],
  ["challenges", "Challenges and risks", ["chairperson", "annual"]],
  ["matters", "Matters for noting and decision", ["secretariat"]],
  ["priorities", "Priorities for the next period", ["chairperson", "annual"]],
  ["requests", "Support requested from the Department", ["chairperson", "annual"]],
  ["appreciation", "Appreciation", ["chairperson", "annual"]],
  ["annexures", "Annexures (registers)", ["secretariat", "annual"]],
];
const SEC = Object.fromEntries(SECTIONS.map(([k, t]) => [k, t]));
const defaultSections = (style, audience) => SECTIONS.filter(([k, , s]) => s.includes(style) && (k !== "requests" || audience === "department")).map(([k]) => k);
/* editable narrative blocks: key → [label, which section it belongs to] */
const NARR = {
  message: ["Message from the Chairperson", "message"],
  intro: ["Purpose and scope (Secretariat)", "intro"],
  challenges: ["Challenges and risks", "challenges"],
  matters: ["Matters for noting and decision", "matters"],
  priorities: ["Priorities for the next period", "priorities"],
  requests: ["Support requested from the Department", "requests"],
  appreciation: ["Appreciation", "appreciation"],
};

/* ------------------------------------------------------------------ helpers --- */
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const day10 = (s) => String(s || "").slice(0, 10);
const longDate = (s) => { if (!s) return ""; const d = new Date(day10(s) + "T12:00:00"); return isNaN(d) ? String(s) : d.toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" }); };
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
const afsDone = (a) => !!a && /review|audit|approv|final|filed|complete|adopt/i.test(a[1] || "");
const done = (s) => /complete|implemented|done|closed|resolved|finalised|achieved/i.test(String(s || ""));
function presets() {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth() + 1, fyEnd = m >= 4 ? y + 1 : y;
  const q = Math.floor((m - 1) / 3), qs = q === 0 ? [y - 1, 9] : [y, (q - 1) * 3];
  const qStart = new Date(qs[0], qs[1], 1), qEnd = new Date(qs[0], qs[1] + 3, 0);
  return {
    lastfy: [`${fyEnd - 2}-04-01`, `${fyEnd - 1}-03-31`, `Financial year ${fyEnd - 2}/${String(fyEnd - 1).slice(2)}`],
    thisfy: [`${fyEnd - 1}-04-01`, today(), `Financial year ${fyEnd - 1}/${String(fyEnd).slice(2)} to date`],
    lastq: [iso(qStart), iso(qEnd), `Quarter ending ${longDate(iso(qEnd))}`],
    lastyear: [`${y - 1}-01-01`, `${y - 1}-12-31`, `Calendar year ${y - 1}`],
    thisyear: [`${y}-01-01`, today(), `${y} to date`],
  };
}

/* ------------------------------------------------------- facts for a period --- */
export function gather(x, from, to) {
  const D = x.DATA, inP = (d) => { const s = day10(d); return !!s && s >= from && s <= to; };
  const T = today();
  const meetings = (D.governance.meetings || []).filter((r) => inP(r[1])).sort((a, b) => String(a[1]).localeCompare(b[1]));
  const resolutions = (D.governance.resolutions || []).filter((r) => inP(r[1])).sort((a, b) => String(a[1]).localeCompare(b[1]));
  const resOpenAll = (D.governance.resolutions || []).filter((r) => !done(r[6]));
  const resOverdue = resOpenAll.filter((r) => r[5] && day10(r[5]) < T);
  const reg = D.beneficiaryCentre.register || [];
  const active = reg.filter((r) => r[8] === "Active");
  const fig = D.beneficiary || {};
  const members = {
    total: active.length || fig.total || 0, verified: active.filter((r) => r[9] === "Verified").length || fig.verified || 0,
    disputedV: active.filter((r) => r[9] === "Disputed").length, female: active.filter((r) => /^f/i.test(r[2] || "")).length || fig.female || 0,
    male: active.filter((r) => /^m/i.test(r[2] || "")).length || fig.male || 0,
    joined: reg.filter((r) => inP(r[7])).length, verifiedInP: reg.filter((r) => r[9] === "Verified" && inP(r[12])).length,
    deceased: reg.filter((r) => r[8] === "Deceased").length, households: (D.beneficiaryCentre.households || []).length || fig.households || 0,
    hhVerified: (D.beneficiaryCentre.households || []).filter((r) => r[17] === "Verified").length,
    withPhone: active.filter((r) => /\d{9}/.test(String(r[6] || "").replace(/\D/g, ""))).length, fromRegister: active.length > 0,
  };
  const succession = (D.beneficiaryCentre.succession || []);
  const disputes = (D.beneficiaryCentre.disputes || []);
  const applications = (D.beneficiaryCentre.applications || []);
  const committee = (D.committee || []);
  const exco = committee.filter((r) => !r[3] || r[3] === "EXCO");
  const govReports = (D.governance.reports || []);
  const grDone = (r) => ["Submitted", "Acknowledged"].includes(r[5]);
  const grPeriod = govReports.filter((r) => inP(r[4]) || inP(r[6]));
  const grOverdue = govReports.filter((r) => !grDone(r) && r[4] && day10(r[4]) < T);
  const afs = (D.finProc.afs || []).slice().sort((a, b) => String(b[0]).localeCompare(String(a[0])));
  const agms = (D.governance.meetings || []).filter((r) => /^agm$/i.test(r[0]) && r[1]).sort((a, b) => String(b[1]).localeCompare(a[1]));
  const policies = (D.admin.policies || []);
  const corr = (D.admin.correspondence || []).filter((r) => inP(r[2]));
  const corrOverdue = (D.admin.correspondence || []).filter((r) => !done(r[8]) && r[6] && day10(r[6]) < T);
  const land = (D.assets.land || []);
  const leases = (D.assets.leases || []).filter((r) => /active|current/i.test(r[7] || "") || (!r[5] || day10(r[5]) >= from));
  const permits = (D.assets.permits || []).filter((r) => r[PM.dir] !== "Held");
  const held = (D.assets.permits || []).filter((r) => r[PM.dir] === "Held");
  const pIssued = permits.filter((r) => inP(r[PM.issuedOn]));
  const pReceived = permits.filter((r) => inP(r[PM.submittedAt]));
  const pFees = permits.filter((r) => r[PM.feeStatus] === "Paid" && inP(r[PM.paidOn])).reduce((s, r) => s + (+r[PM.fee] || 0), 0);
  const pByType = {}; pIssued.forEach((r) => (pByType[r[PM.type] || "Other"] = (pByType[r[PM.type] || "Other"] || 0) + 1));
  const heldExpiring = held.filter((r) => { const to2 = r[PM.to] || r[PM.validText]; return /^\d{4}-\d{2}-\d{2}/.test(to2 || "") && day10(to2) <= iso(new Date(Date.now() + 90 * 864e5)); });
  const infra = (D.assets.infrastructure || []);
  const maint = (D.assets.maintenance || []).filter((r) => inP(r[4]));
  const txns = (D.finProc.transactions || []).filter((r) => inP(r[0]));
  const income = txns.filter((r) => /income|receipt|revenue/i.test(r[3] || "")), expense = txns.filter((r) => /expense|expenditure|payment/i.test(r[3] || ""));
  const byCat = (rows) => { const o = {}; rows.forEach((r) => (o[r[2] || "Uncategorised"] = (o[r[2] || "Uncategorised"] || 0) + (+r[4] || 0))); return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  const fin = {
    fromTxns: txns.length > 0, income: income.reduce((s, r) => s + (+r[4] || 0), 0), expense: expense.reduce((s, r) => s + (+r[4] || 0), 0),
    incomeByCat: byCat(income), expenseByCat: byCat(expense), txns: txns.length, reconciled: txns.filter((r) => r[7]).length,
    budget: D.finance.annualBudget || 0, ytdIncB: D.finance.ytdIncomeBudget || 0, ytdIncA: D.finance.ytdIncomeActual || 0,
    ytdExpB: D.finance.ytdExpBudget || 0, ytdExpA: D.finance.ytdExpActual || 0, cash: D.finance.cashBalance || 0,
    categories: (D.finance.categories || []).filter((c) => +c[1] || +c[2]),
    recon: (D.finProc.bankRecon || []).slice(-1)[0] || null, memberPay: (D.finProc.memberPay || []).filter((r) => String(r[4] || "").match(/\d{4}/) && (inP(r[4]) || String(r[4]).includes(from.slice(0, 4)) || String(r[4]).includes(to.slice(0, 4)))),
    afs: afs[0] || null,
  };
  const staff = (D.hr.staff || []).filter((r) => /active|permanent|employed/i.test(r[7] || "") || !r[7]);
  const vacancies = (D.hr.positions || []).filter((r) => /vacant/i.test(r[5] || ""));
  const projects = (D.projects || []);
  const enterprises = (D.productivity.enterprises || []);
  const partnerships = (D.commercial.partnerships || []);
  const markets = (D.commercial.markets || []);
  const revenue = (D.commercial.revenue || []).filter((r) => /active/i.test(r[4] || ""));
  const actions = (D.actions || []);
  const actOpen = actions.filter((r) => r[5] !== "Completed");
  const summary = x.summary ? x.summary() : null;
  return {
    from, to, cpa: D.cpa, meetings, resolutions, resOpenAll, resOverdue, members, committee, exco, committees: D.governance.committees || [],
    succession, successionP: succession.filter((r) => inP(r[5])), disputes, disputesP: disputes.filter((r) => inP(r[4])), disputesOpen: disputes.filter((r) => !done(r[5])),
    applications, applicationsP: applications.filter((r) => inP(r[10])), coi: (D.governance.coi || []), coiP: (D.governance.coi || []).filter((r) => inP(r[4])),
    calendar: (D.governance.calendar || []).filter((r) => inP(r[2])), govReports, grPeriod, grOverdue, grDone, afs, lastAgm: agms[0] || null,
    policies, policiesDue: policies.filter((r) => r[4] && day10(r[4]) < T), corr, corrIn: corr.filter((r) => /in/i.test(r[1] || "")).length, corrOut: corr.filter((r) => /out/i.test(r[1] || "")).length, corrOverdue,
    records: (D.admin.records || []), land, landHa: land.reduce((s, r) => s + (+r[2] || 0), 0) || D.cpa.landExtent || 0, leases, allocations: D.assets.allocations || [],
    permits, pIssued, pReceived, pFees, pByType, pOpen: permits.filter((r) => ["Application Received", "Under Review", "Site Inspection", "More Info Needed", "Awaiting Decision", "Awaiting Payment", "Approved"].includes(permitStage(r))),
    pActive: permits.filter((r) => permitStage(r) === "Issued"), held, heldExpiring, infra, maint, fin, staff, vacancies, payroll: (D.hr.payroll || []).slice(-1)[0] || null,
    projects, enterprises, prodRecords: D.productivity.records || [], water: D.productivity.water || [], partnerships, markets, revenue, impact: D.impact || {},
    actions, actOpen, actOverdue: actOpen.filter((r) => r[5] === "Overdue" || (r[4] && day10(r[4]) < T)), summary,
    scoreDomains: x.domainScores ? x.domainScores() : [],
  };
}

/* ------------------------------------------------- narrative drafted from data --- */
export function draft(key, f, style, audience) {
  const cpa = f.cpa.name || "the Association", period = `${longDate(f.from)} to ${longDate(f.to)}`;
  const vPct = pct(f.members.verified, f.members.total);
  const bits = [];
  if (key === "message") {
    bits.push(`It is my privilege, on behalf of the Executive Committee, to present this report on the affairs of ${cpa} for the period ${period}.`);
    const did = [];
    if (f.meetings.length) did.push(`convened ${plural(f.meetings.length, "meeting")} of its structures`);
    if (f.resolutions.length) did.push(`adopted ${plural(f.resolutions.length, "resolution")}`);
    if (f.members.verifiedInP) did.push(`verified ${plural(f.members.verifiedInP, "member")}`);
    if (f.pIssued.length) did.push(`issued ${plural(f.pIssued.length, "permit")} for the regulated use of our land and natural resources`);
    if (did.length) bits.push(`During this period the Association ${did.slice(0, -1).join(", ")}${did.length > 1 ? " and " : ""}${did.slice(-1)}.`);
    if (f.members.total) bits.push(`Our register now records ${f.members.total.toLocaleString("en-ZA")} members${f.members.households ? ` in ${f.members.households.toLocaleString("en-ZA")} households` : ""}, of whom ${vPct}% have been verified.`);
    if (f.fin.fromTxns) bits.push(`The Association received ${x$(f.fin.income)} and spent ${x$(f.fin.expense)} during the period, and its books are being kept in line with the Constitution and the CPA Act.`);
    if (f.projects.length) bits.push(`We continue to advance ${plural(f.projects.length, "development project")} that will turn our restored land into lasting livelihoods.`);
    bits.push(`These results reflect the commitment of our members, the Executive Committee, our staff and our partners — not least the ${DEPT} — to the vision of restitution: land that is held securely, governed accountably and used productively for the benefit of all beneficiaries.`);
    return bits.join(" ");
  }
  if (key === "intro") {
    return `1. The Secretariat hereby reports to ${audience === "department" ? "the Honourable Minister, through the Registrar of Communal Property Associations," : audience === "members" ? "the members of the Association" : audience === "exco" ? "the Executive Committee" : "the Association's partners"} on the administration of ${cpa}${f.cpa.reg ? ` (registration no. ${f.cpa.reg})` : ""} for the period ${period}.\n` +
      `2. The report is submitted in accordance with the Constitution of the Association and the Communal Property Associations Act, 1996 (Act No. 28 of 1996), and covers governance and meetings, resolutions, the register of members, statutory compliance, administration, land and assets, human resources and financial administration.\n` +
      `3. All figures are drawn from the Association's registers as maintained on the CPA360 platform on the date of this report.`;
  }
  if (key === "challenges") {
    if (f.grOverdue.length) bits.push(`${plural(f.grOverdue.length, "statutory return")} to the Department ${f.grOverdue.length === 1 ? "is" : "are"} overdue (${f.grOverdue.slice(0, 3).map((r) => r[1]).join("; ")}).`);
    if (f.members.total && vPct < 100) bits.push(`${(f.members.total - f.members.verified).toLocaleString("en-ZA")} members (${100 - vPct}%) are not yet verified, which delays the finalisation of the register and of benefit distribution.`);
    if (f.disputesOpen.length) bits.push(`${plural(f.disputesOpen.length, "membership or land dispute")} remain${f.disputesOpen.length === 1 ? "s" : ""} unresolved.`);
    if (f.resOverdue.length) bits.push(`${plural(f.resOverdue.length, "resolution")} ${f.resOverdue.length === 1 ? "has" : "have"} passed ${f.resOverdue.length === 1 ? "its" : "their"} implementation date.`);
    const risky = f.projects.filter((p) => /risk|delay/i.test(p[5] || ""));
    if (risky.length) bits.push(`${plural(risky.length, "project")} ${risky.length === 1 ? "is" : "are"} at risk or delayed (${risky.slice(0, 3).map((p) => p[0]).join(", ")}).`);
    if (f.heldExpiring.length) bits.push(`${plural(f.heldExpiring.length, "licence")} held by the Association expire${f.heldExpiring.length === 1 ? "s" : ""} within 90 days (${f.heldExpiring.slice(0, 3).map((r) => r[PM.name] || r[PM.type]).join(", ")}).`);
    if (f.fin.afs && !afsDone(f.fin.afs)) bits.push(`The annual financial statements for ${f.fin.afs[0]} are not yet finalised (status: ${f.fin.afs[1]}).`);
    if (f.policiesDue.length) bits.push(`${plural(f.policiesDue.length, "policy", "policies")} ${f.policiesDue.length === 1 ? "is" : "are"} past ${f.policiesDue.length === 1 ? "its" : "their"} review date.`);
    if (f.corrOverdue.length) bits.push(`${plural(f.corrOverdue.length, "item")} of correspondence await${f.corrOverdue.length === 1 ? "s" : ""} a response past the due date.`);
    return bits.length ? bits.map((b) => "• " + b).join("\n") : "• No material risks were identified from the Association's registers for this period.";
  }
  if (key === "matters") {
    const n = [], d = [];
    n.push(`The report of the Secretariat for the period ${period}.`);
    if (f.meetings.length) n.push(`The ${plural(f.meetings.length, "meeting")} held and the attendance recorded (Annexure B).`);
    if (f.members.joined || f.members.verifiedInP) n.push(`The movements in the register of members: ${f.members.joined} new, ${f.members.verifiedInP} verified.`);
    if (f.grOverdue.length) d.push(`To approve a plan to file the ${plural(f.grOverdue.length, "overdue statutory return")} with the Department.`);
    if (f.resOverdue.length) d.push(`To review the ${plural(f.resOverdue.length, "resolution")} whose implementation is overdue and set new dates (Annexure A).`);
    if (f.policiesDue.length) d.push(`To review and re-adopt ${plural(f.policiesDue.length, "policy", "policies")} past ${f.policiesDue.length === 1 ? "its" : "their"} review date.`);
    if (f.disputesOpen.length) d.push(`To give direction on the ${plural(f.disputesOpen.length, "unresolved dispute")}.`);
    if (f.fin.afs && !afsDone(f.fin.afs)) d.push(`To expedite the finalisation of the ${f.fin.afs[0]} annual financial statements.`);
    return "For noting:\n" + n.map((s, i) => `${i + 1}. ${s}`).join("\n") + (d.length ? "\n\nFor decision:\n" + d.map((s, i) => `${i + 1}. ${s}`).join("\n") : "");
  }
  if (key === "priorities") {
    const next = f.govReports.filter((r) => !f.grDone(r) && r[4] && day10(r[4]) >= today()).sort((a, b) => String(a[4]).localeCompare(b[4])).slice(0, 3);
    next.forEach((r) => bits.push(`File the ${r[1]}${r[3] ? ` (${r[3]})` : ""} with the Department by ${longDate(r[4])}.`));
    if (f.members.total && pct(f.members.verified, f.members.total) < 100) bits.push(`Complete the verification of the remaining ${(f.members.total - f.members.verified).toLocaleString("en-ZA")} members and finalise the register.`);
    f.projects.filter((p) => !/complete/i.test(p[5] || "")).slice(0, 3).forEach((p) => bits.push(`Advance the ${p[0]} project${p[1] ? ` (currently at ${p[1]} stage, ${Math.round(+p[4] || 0)}% complete)` : ""}.`));
    f.actOpen.slice().sort((a, b) => String(a[4] || "9").localeCompare(String(b[4] || "9"))).slice(0, 3).forEach((a) => bits.push(`${a[2]}${a[4] ? ` (due ${longDate(a[4])})` : ""}.`));
    if ((!f.lastAgm || day10(f.lastAgm[1]) < iso(new Date(Date.now() - 300 * 864e5))) && !bits.some((b) => /\bAGM\b|annual general/i.test(b))) bits.push("Convene the Annual General Meeting within the period required by the Constitution and the CPA Act.");
    return bits.length ? bits.map((b) => "• " + b).join("\n") : "• Consolidate the gains of the period and maintain full compliance with the CPA Act.";
  }
  if (key === "requests") {
    bits.push("The Association respectfully requests the Department's support in the following areas:");
    const r = [];
    if (f.members.total && pct(f.members.verified, f.members.total) < 90) r.push("Assistance with beneficiary verification, including access to records held by the Department and the Commission on Restitution of Land Rights.");
    if (f.disputesOpen.length) r.push("Mediation support for the unresolved membership and land disputes.");
    if (f.fin.afs && !afsDone(f.fin.afs)) r.push("Support for the independent review or audit of the annual financial statements.");
    if (f.projects.some((p) => (+p[2] || 0) > (+p[3] || 0) && !/funded/i.test(p[6] || ""))) r.push("Post-settlement and development funding for the projects listed in this report.");
    r.push("Training for the Executive Committee on governance, financial management and the CPA Act.");
    r.push("Continued guidance from the Registrar of Communal Property Associations on compliance and the prescribed returns.");
    return bits[0] + "\n" + r.map((s, i) => `(${String.fromCharCode(97 + i)}) ${s}`).join("\n");
  }
  if (key === "appreciation") {
    return `The Executive Committee extends its sincere appreciation to the members of ${cpa} for their trust and participation; to the traditional and community leadership; to the officials of the ${DEPT}, in particular the Registrar of Communal Property Associations and the provincial office; and to every partner who has supported the Association during this period. Together we will continue to build an Association that our children will be proud to inherit.`;
  }
  return "";
}
let x$ = (n) => "R " + Math.round(+n || 0).toLocaleString("en-ZA");

/* ------------------------------------------------------------- the document --- */
function docCss(x, word) {
  const p = x.DATA.cpa.brandPrimary || "#1F3864", s = x.DATA.cpa.brandSecondary || "#3B6532";
  return `
  @page{size:A4;margin:22mm 20mm 20mm;}
  ${word ? "" : "@page{@bottom-right{content:'Page ' counter(page);font:9pt Georgia,serif;color:#777;}}"}
  body{font-family:Georgia,'Times New Roman',serif;font-size:11pt;line-height:1.55;color:#1d1d1d;margin:0;}
  .cover{min-height:${word ? "auto" : "226mm"};display:flex;flex-direction:column;justify-content:space-between;padding:${word ? "0" : "6mm 0 0"};page-break-after:always;}
  .cover .logo{max-height:90px;max-width:220px;}
  .cover .org{font:700 11pt Arial,sans-serif;letter-spacing:2.5pt;text-transform:uppercase;color:${s};margin-top:14pt;}
  .cover h1{font-size:30pt;line-height:1.15;color:${p};margin:26pt 0 8pt;font-weight:400;}
  .cover .period{font:13pt Arial,sans-serif;color:#333;}
  .cover .bar{height:6pt;background:${p};margin:20pt 0;width:120pt;}
  .cover .to{font:10.5pt Arial,sans-serif;color:#333;white-space:pre-line;border-left:3pt solid ${s};padding-left:10pt;margin-top:24pt;}
  .cover .meta{font:9.5pt Arial,sans-serif;color:#555;border-top:.75pt solid #ccc;padding-top:8pt;}
  .draft{position:fixed;top:40%;left:8%;right:8%;text-align:center;font:700 96pt Arial,sans-serif;color:rgba(160,30,30,.08);transform:rotate(-28deg);z-index:0;pointer-events:none;}
  h2{font:700 15pt Arial,sans-serif;color:${p};border-bottom:2pt solid ${p};padding-bottom:3pt;margin:22pt 0 10pt;page-break-after:avoid;}
  h3{font:700 11.5pt Arial,sans-serif;color:${s};margin:14pt 0 6pt;page-break-after:avoid;}
  p{margin:0 0 8pt;text-align:justify;} .np{margin:0 0 7pt 26pt;text-indent:-26pt;text-align:justify;}
  .np b.n{display:inline-block;width:26pt;text-indent:0;font-weight:400;color:#555;}
  ul{margin:4pt 0 10pt 18pt;padding:0;} li{margin:0 0 4pt;}
  table{border-collapse:collapse;width:100%;margin:6pt 0 12pt;font:9.5pt Arial,sans-serif;page-break-inside:auto;}
  th,td{border:.75pt solid #c7c7c7;padding:5pt 7pt;text-align:left;vertical-align:top;}
  th{background:${p};color:#fff;font-weight:700;} tr:nth-child(even) td{background:#f6f7f9;}
  td.n,th.n{text-align:right;white-space:nowrap;}
  .kpi{width:100%;border-collapse:separate;border-spacing:6pt;margin:4pt -6pt 10pt;}
  .kpi td{border:0;background:#f3f5f8 !important;border-top:3pt solid ${s};padding:9pt 10pt;width:25%;vertical-align:top;}
  .kpi b{display:block;white-space:nowrap;font:700 15.5pt Arial,sans-serif;color:${p};line-height:1.1;} .kpi span{font:8.5pt Arial,sans-serif;color:#555;}
  .toc{font:10.5pt Arial,sans-serif;} .toc div{display:flex;gap:6pt;border-bottom:.5pt dotted #bbb;padding:4pt 0;} .toc .k{width:26pt;color:#777;}
  .note{font:9pt Arial,sans-serif;color:#666;font-style:italic;}
  .ok{color:#2f6b2a;font-weight:700;} .bad{color:#9b2c22;font-weight:700;} .part{color:#8a5a0b;font-weight:700;}
  .signoff{page-break-inside:avoid;} .sig{width:100%;border-collapse:collapse;margin-top:14pt;} .sig td{border:0;padding:0 14pt 0 0;width:50%;font:9.5pt Arial,sans-serif;vertical-align:bottom;background:none !important;}
  .sig .space{height:52pt;vertical-align:bottom;} .sig .line{border-top:.75pt solid #333;padding-top:4pt;line-height:1.45;}
  .sig .img{height:46pt;border:0;vertical-align:bottom;}
  .pb{page-break-before:always;}
  .chart{margin:4pt 0 12pt;}
  `;
}
const pb = (word) => (word ? `<br clear=all style='mso-special-character:line-break;page-break-before:always'>` : `<div class="pb"></div>`);

function barChart(rows, color, fmt) {
  if (!rows.length) return "";
  const max = Math.max(...rows.map((r) => r[1]), 1), h = rows.length * 22 + 8;
  return `<svg class="chart" width="100%" viewBox="0 0 600 ${h}" xmlns="http://www.w3.org/2000/svg" role="img">${rows.map((r, i) => {
    const w = Math.max(2, (r[1] / max) * 330), y = 4 + i * 22;
    return `<text x="0" y="${y + 14}" font-family="Arial" font-size="11" fill="#333">${esc0(String(r[0]).slice(0, 34))}</text><rect x="210" y="${y + 3}" width="${w}" height="14" rx="2" fill="${color}"/><text x="${216 + w}" y="${y + 14}" font-family="Arial" font-size="11" fill="#333">${esc0(fmt(r[1]))}</text>`;
  }).join("")}</svg>`;
}
const esc0 = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

/** The full report as an HTML document. cfg = { style, audience, title, from, to, sections:[keys], narrative:{} } */
export function buildDocument(x, cfg, opts = {}) {
  const e = esc0, word = !!opts.word, f = gather(x, cfg.from, cfg.to), st = STYLES[cfg.style], aud = AUDIENCES[cfg.audience] || AUDIENCES.department;
  x$ = x.fmtR || x$;
  const R = x$, cpa = f.cpa, period = `${longDate(cfg.from)} – ${longDate(cfg.to)}`;
  const N = (k) => { const v = (cfg.narrative || {})[k]; return v != null && String(v).trim() ? String(v) : draft(k, f, cfg.style, cfg.audience); };
  const paras = (txt) => String(txt).split(/\n{2,}|\n(?=(?:\d+\.|•|\([a-z]\)|For noting|For decision))/).map((s) => s.trim()).filter(Boolean).map((s) => {
    if (/^(For noting|For decision):?$/i.test(s)) return `<h3>${e(s.replace(/:$/, ""))}</h3>`;
    if (/^(For noting|For decision):/i.test(s)) { const [h, ...rest] = s.split("\n"); return `<h3>${e(h.replace(/:$/, ""))}</h3>${paras(rest.join("\n"))}`; }
    const m = /^(\d+\.|•|\([a-z]\))\s*([\s\S]*)$/.exec(s);
    return m ? `<p class="np"><b class="n">${e(m[1])}</b>${e(m[2]).replace(/\n/g, "<br>")}</p>` : `<p>${e(s).replace(/\n/g, "<br>")}</p>`;
  }).join("");
  const table = (head, rows, numCols = []) => rows.length ? `<table><thead><tr>${head.map((h, i) => `<th${numCols.includes(i) ? ' class="n"' : ""}>${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${numCols.includes(i) ? ' class="n"' : ""}>${c == null || c === "" ? "—" : e(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : `<p class="note">None recorded for this period.</p>`;
  const kv = (rows) => `<table>${rows.filter((r) => r[1] !== undefined && r[1] !== null && r[1] !== "").map((r) => `<tr><td style="width:46%;font-weight:700;">${e(r[0])}</td><td>${r[2] ? r[1] : e(r[1])}</td></tr>`).join("")}</table>`;
  const kpis = (items) => `<table class="kpi"><tr>${items.slice(0, 4).map((k) => `<td><b>${e(k[0])}</b><span>${e(k[1])}</span></td>`).join("")}</tr>${items.length > 4 ? `<tr>${items.slice(4, 8).map((k) => `<td><b>${e(k[0])}</b><span>${e(k[1])}</span></td>`).join("")}</tr>` : ""}</table>`;
  const vPct = pct(f.members.verified, f.members.total);
  const sel = (cfg.sections || defaultSections(cfg.style, cfg.audience)).filter((k) => SEC[k]);
  let n = 0;
  const out = [], toc = [];
  const H = (k) => { n++; toc.push([n, SEC[k]]); return `<h2>${n}. ${e(SEC[k])}</h2>`; };
  const S = {
    summary: () => H("summary") + paras(`${cpa.name} presents this ${st.label.toLowerCase()} for the period ${period}. The key indicators for the period are summarised below; the detail follows in the sections of this report.`) +
      kpis([[f.members.total.toLocaleString("en-ZA"), "Members on the register"], [`${vPct}%`, "Members verified"], [String(f.meetings.length), "Meetings held"], [String(f.resolutions.length), "Resolutions adopted"],
        [`${f.govReports.filter(f.grDone).length}/${f.govReports.length || 0}`, "Statutory returns filed"], [f.fin.fromTxns ? R(f.fin.income) : R(f.fin.ytdIncA), f.fin.fromTxns ? "Income for the period" : "Income year to date"],
        [String(f.pIssued.length), "Permits issued"], [f.summary ? `${f.summary.score}/100` : "—", f.summary ? `Institutional score · ${f.summary.band}` : "Institutional score"]]) +
      (f.grOverdue.length || f.disputesOpen.length ? paras(`Matters requiring attention: ${[f.grOverdue.length && plural(f.grOverdue.length, "overdue statutory return"), f.disputesOpen.length && plural(f.disputesOpen.length, "open dispute"), f.resOverdue.length && plural(f.resOverdue.length, "overdue resolution")].filter(Boolean).join(", ")}. These are addressed in the sections on challenges and compliance.`) : ""),
    message: () => H("message") + paras(N("message")),
    highlights: () => {
      const h = [];
      if (f.members.verifiedInP) h.push(`${plural(f.members.verifiedInP, "member")} verified; verification now stands at ${vPct}% of ${f.members.total.toLocaleString("en-ZA")} members.`);
      if (f.members.joined) h.push(`${plural(f.members.joined, "member")} added to the register.`);
      if (f.meetings.length) h.push(`${plural(f.meetings.length, "meeting")} of the Association's structures convened (${[...new Set(f.meetings.map((m) => m[0]))].join(", ")}).`);
      if (f.lastAgm && day10(f.lastAgm[1]) >= cfg.from && day10(f.lastAgm[1]) <= cfg.to) h.push(`Annual General Meeting held on ${longDate(f.lastAgm[1])}${f.lastAgm[4] ? ` with ${f.lastAgm[4]} members in attendance` : ""}.`);
      const filed = f.grPeriod.filter(f.grDone);
      if (filed.length) h.push(`${plural(filed.length, "statutory return")} filed with the Department.`);
      if (f.pIssued.length) h.push(`${plural(f.pIssued.length, "natural-resource permit")} issued${f.pFees ? `, raising ${R(f.pFees)} in permit fees` : ""}.`);
      if (f.fin.fromTxns && f.fin.income) h.push(`${R(f.fin.income)} income received and ${R(f.fin.expense)} spent.`);
      if (f.impact.jobsThisYear) h.push(`${f.impact.jobsThisYear} jobs supported this year (${f.impact.jobsCumulative || f.impact.jobsThisYear} cumulative).`);
      f.projects.filter((p) => /complete/i.test(p[5] || "") || (+p[4] || 0) >= 50).slice(0, 3).forEach((p) => h.push(`${p[0]}: ${Math.round(+p[4] || 0)}% complete.`));
      if (f.partnerships.filter((p) => /active/i.test(p[5] || "")).length) h.push(`${plural(f.partnerships.filter((p) => /active/i.test(p[5] || "")).length, "active partnership")} supporting the Association.`);
      return H("highlights") + (h.length ? `<ul>${h.map((t) => `<li>${e(t)}</li>`).join("")}</ul>` : `<p class="note">Add highlights in the Chairperson's message.</p>`);
    },
    intro: () => H("intro") + paras(N("intro")),
    governance: () => {
      const kinds = {}; f.meetings.forEach((m) => (kinds[m[0]] = (kinds[m[0]] || 0) + 1));
      const quor = f.meetings.filter((m) => /yes|quorate|met|achieved|✓/i.test(m[3] || "")).length;
      return H("governance") +
        paras(`The Association is governed by its Executive Committee, elected by the members in terms of the Constitution${f.committees.length ? `, supported by ${plural(f.committees.length, "committee")} (${f.committees.map((c) => c[0]).join(", ")})` : ""}.${f.summary ? ` On the CPA360 institutional assessment the Association scores ${f.summary.score} out of 100 (${f.summary.band} maturity) and is at Stage ${f.summary.stageN} — ${f.summary.stageName} — of its development journey.` : ""}`) +
        `<h3>Executive Committee and office bearers</h3>` + table(["Position", "Name", "Term", "Structure"], f.committee.map((r) => [r[0], r[1], r[2], r[3] || "EXCO"])) +
        `<h3>Meetings held during the period</h3>` +
        paras(f.meetings.length ? `${plural(f.meetings.length, "meeting")} ${f.meetings.length === 1 ? "was" : "were"} held: ${Object.entries(kinds).map(([k, v]) => `${v} × ${k}`).join(", ")}.${quor ? ` A quorum was recorded at ${quor} of them.` : ""} The register of meetings is attached as Annexure B.` : "No meetings were recorded for this period.") +
        (f.summary && f.scoreDomains.length ? `<h3>Institutional performance</h3>` + table(["Domain", "Score", "Out of"], f.scoreDomains.map((d) => [d.name, String(d.score), String(d.weight)]), [1, 2]) : "");
    },
    resolutions: () => {
      const impl = f.resolutions.filter((r) => done(r[6])).length;
      return H("resolutions") + paras(`${plural(f.resolutions.length, "resolution")} ${f.resolutions.length === 1 ? "was" : "were"} adopted during the period, of which ${impl} ${impl === 1 ? "has" : "have"} been implemented. Across all periods, ${plural(f.resOpenAll.length, "resolution")} ${f.resOpenAll.length === 1 ? "remains" : "remain"} open${f.resOverdue.length ? `, ${f.resOverdue.length} of them past the implementation date` : ""}.`) +
        table(["Ref.", "Date", "Decision", "Responsible", "Due", "Status"], f.resolutions.map((r) => [r[0], longDate(r[1]), r[3], r[4], longDate(r[5]), r[6]]));
    },
    members: () => H("members") +
      paras(`The register of members is maintained by the Secretariat in terms of the Constitution and the CPA Act. At the date of this report it records ${f.members.total.toLocaleString("en-ZA")} active members${f.members.households ? ` in ${f.members.households.toLocaleString("en-ZA")} households` : ""}; ${f.members.verified.toLocaleString("en-ZA")} (${vPct}%) have been verified against identity and family-tree evidence.`) +
      kpis([[f.members.total.toLocaleString("en-ZA"), "Active members"], [`${vPct}%`, "Verified"], [String(f.members.joined), "Added this period"], [String(f.members.verifiedInP), "Verified this period"]]) +
      kv([["Women / men", f.members.female || f.members.male ? `${f.members.female.toLocaleString("en-ZA")} / ${f.members.male.toLocaleString("en-ZA")}` : ""],
        ["Households (verified)", f.members.households ? `${f.members.households} (${f.members.hhVerified} verified)` : ""],
        ["Members with a cell number on record", f.members.fromRegister ? `${f.members.withPhone.toLocaleString("en-ZA")} (${pct(f.members.withPhone, f.members.total)}%)` : ""],
        ["Membership applications lodged this period", String(f.applicationsP.length)], ["Succession cases lodged this period", String(f.successionP.length)],
        ["Deceased members recorded", String(f.members.deceased)], ["Disputes raised this period / open", `${f.disputesP.length} / ${f.disputesOpen.length}`]]) +
      (f.disputesOpen.length ? `<h3>Open disputes</h3>` + table(["Ref.", "Type", "Raised", "Status"], f.disputesOpen.map((r) => [r[0], r[1], longDate(r[4]), r[5]])) : ""),
    compliance: () => {
      const a = f.lastAgm, ref = new Date(cfg.to + "T12:00:00"), agmOk = a && day10(a[1]) <= cfg.to && day10(a[1]) >= iso(new Date(ref.getTime() - 400 * 864e5));
      const typeRow = (t, label) => { const r = f.govReports.filter((g) => g[0] === t).sort((p, q) => String(q[4]).localeCompare(String(p[4])))[0]; return [label, r ? `${r[5]}${r[6] ? ` (${longDate(r[6])})` : r[4] ? ` — due ${longDate(r[4])}` : ""}` : "Not tracked", r ? (f.grDone(r) ? "ok" : r[4] && day10(r[4]) < today() ? "bad" : "part") : "part"]; };
      const rows = [
        ["Annual General Meeting held (at least once a year)", a ? `Last AGM ${longDate(a[1])}` : "No AGM recorded", a ? (agmOk ? "ok" : "bad") : "bad"],
        typeRow("agm_minutes", "AGM notice and minutes furnished to the Director-General"),
        typeRow("committee_return", "Governing body (committee) return"),
        typeRow("afs", "Annual financial statements (independently verified)"),
        typeRow("membership", "Membership list update"),
        typeRow("land_tx", "Land transactions report"),
        ["Register of members maintained", f.members.total ? `${f.members.total.toLocaleString("en-ZA")} members, ${vPct}% verified` : "Not on record", f.members.total ? (vPct >= 80 ? "ok" : "part") : "bad"],
        ["Conflict-of-interest declarations", f.coi.length ? `${f.coi.length} on record (${f.coiP.length} this period)` : "None on record", f.coi.length ? "ok" : "part"],
        ["Policies current (not past review date)", f.policies.length ? `${f.policies.length - f.policiesDue.length} of ${f.policies.length} current` : "No policies recorded", f.policies.length ? (f.policiesDue.length ? "part" : "ok") : "part"],
      ];
      const mark = { ok: "✓ Compliant", part: "◐ In progress", bad: "✗ Not compliant" };
      return H("compliance") + paras(`The Association's compliance with the Communal Property Associations Act, 1996, the regulations and the requirements of the Registrar is summarised below. ${f.grOverdue.length ? `${plural(f.grOverdue.length, "return")} ${f.grOverdue.length === 1 ? "is" : "are"} overdue and ${f.grOverdue.length === 1 ? "is" : "are"} being prioritised.` : "No statutory return is overdue."}`) +
        `<table><thead><tr><th>Requirement</th><th>Position</th><th>Status</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${e(r[0])}</td><td>${e(r[1])}</td><td class="${r[2]}">${mark[r[2]]}</td></tr>`).join("")}</tbody></table>` +
        (f.grPeriod.length ? `<h3>Returns due or filed in the period</h3>` + table(["Return", "Period", "Due", "Status", "Filed", "Dept. ref."], f.grPeriod.map((r) => [r[1], r[3], longDate(r[4]), r[5], longDate(r[6]), r[8]])) : "");
    },
    admin: () => H("admin") +
      paras(`During the period the Secretariat recorded ${plural(f.corr.length, "item")} of correspondence (${f.corrIn} incoming, ${f.corrOut} outgoing)${f.corrOverdue.length ? `; ${f.corrOverdue.length} ${f.corrOverdue.length === 1 ? "awaits" : "await"} a response past the due date` : ""}. The Association maintains ${plural(f.policies.length, "policy", "policies")} and ${plural(f.records.length, "record series", "record series")} in its records management system.`) +
      (f.corr.length ? table(["Ref.", "Date", "In/Out", "Party", "Subject", "Status"], f.corr.slice(0, 25).map((r) => [r[0], longDate(r[2]), r[1], r[3], r[4], r[8]])) : "") +
      (f.policiesDue.length ? `<h3>Policies due for review</h3>` + table(["Policy", "Version", "Review due", "Owner"], f.policiesDue.map((r) => [r[0], r[2], longDate(r[4]), r[5]])) : ""),
    land: () => {
      const uses = {}; f.land.forEach((r) => (uses[r[1] || "Unspecified"] = (uses[r[1] || "Unspecified"] || 0) + (+r[2] || 0)));
      const cond = {}; f.infra.forEach((r) => (cond[r[5] || "Unknown"] = (cond[r[5] || "Unknown"] || 0) + 1));
      return H("land") +
        paras(`The Association holds ${f.landHa ? `${Math.round(f.landHa).toLocaleString("en-ZA")} hectares` : "its land"}${f.land.length ? ` across ${plural(f.land.length, "portion")}` : ""} on behalf of its members.${f.leases.length ? ` ${plural(f.leases.length, "lease")} ${f.leases.length === 1 ? "is" : "are"} in place, generating ${R(f.leases.reduce((s, r) => s + (+r[6] || 0), 0))} in rental.` : ""}${f.allocations.length ? ` ${plural(f.allocations.length, "land-use allocation")} to members ${f.allocations.length === 1 ? "is" : "are"} recorded.` : ""}`) +
        (Object.keys(uses).length ? table(["Land use", "Hectares"], Object.entries(uses).map(([k, v]) => [k, Math.round(v).toLocaleString("en-ZA")]), [1]) : "") +
        `<h3>Natural-resource permits</h3>` +
        paras(`The use of the Association's land and natural resources is regulated through permits. During the period ${plural(f.pReceived.length, "application")} ${f.pReceived.length === 1 ? "was" : "were"} received and ${plural(f.pIssued.length, "permit")} issued${f.pFees ? `, with ${R(f.pFees)} collected in fees` : ""}. ${plural(f.pActive.length, "permit")} ${f.pActive.length === 1 ? "is" : "are"} currently active and ${plural(f.pOpen.length, "application")} ${f.pOpen.length === 1 ? "is" : "are"} in process.`) +
        (Object.keys(f.pByType).length ? table(["Permit type", "Issued in period"], Object.entries(f.pByType), [1]) : "") +
        (f.held.length ? `<h3>Licences held by the Association</h3>` + table(["Licence", "Authority", "Valid until", "Status"], f.held.map((r) => [r[PM.name] || r[PM.type], r[PM.authority], longDate(r[PM.to]) || r[PM.validText], r[PM.status]])) : "") +
        (f.infra.length ? `<h3>Infrastructure</h3>` + paras(`${plural(f.infra.length, "infrastructure asset")} valued at ${R(f.infra.reduce((s, r) => s + (+r[4] || 0), 0))}: ${Object.entries(cond).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(", ")}.${f.maint.length ? ` ${plural(f.maint.length, "maintenance task")} completed in the period at a cost of ${R(f.maint.reduce((s, r) => s + (+r[5] || 0), 0))}.` : ""}`) : "");
    },
    economic: () => H("economic") +
      paras(`${f.enterprises.length ? `The Association operates ${plural(f.enterprises.length, "enterprise")} on its land (${f.enterprises.slice(0, 5).map((r) => r[1]).join(", ")}). ` : ""}${f.projects.length ? `${plural(f.projects.length, "development project")} with a combined budget of ${R(f.projects.reduce((s, p) => s + (+p[2] || 0), 0))} ${f.projects.length === 1 ? "is" : "are"} in the pipeline.` : "No development projects are recorded yet."}${f.revenue.length ? ` The Association has ${plural(f.revenue.length, "active revenue stream")} worth ${R(f.revenue.reduce((s, r) => s + (+r[2] || 0), 0))} a year.` : ""}`) +
      (f.projects.length ? table(["Project", "Stage", "Budget", "Spent", "Progress", "Status", "Funder"], f.projects.map((p) => [p[0], p[1], R(p[2]), R(p[3]), `${Math.round(+p[4] || 0)}%`, p[5], p[7]]), [2, 3, 4]) : "") +
      (f.enterprises.length ? `<h3>Enterprises</h3>` + table(["Enterprise", "Type", "Portion", "Hectares", "Status"], f.enterprises.map((r) => [r[1], r[0], r[2], r[3] ? String(r[3]) : "", r[6]]), [3]) : ""),
    finance: () => {
      const F = f.fin;
      const body = F.fromTxns
        ? paras(`During the period the Association received ${R(F.income)} and incurred expenditure of ${R(F.expense)}, ${F.income >= F.expense ? `a surplus of ${R(F.income - F.expense)}` : `a deficit of ${R(F.expense - F.income)}`}. ${F.reconciled}/${F.txns} transactions have been reconciled to the bank statement.${F.cash ? ` The cash balance at the date of this report is ${R(F.cash)}.` : ""}`) +
          kpis([[R(F.income), "Income"], [R(F.expense), "Expenditure"], [R(F.income - F.expense), F.income >= F.expense ? "Surplus" : "Deficit"], [F.cash ? R(F.cash) : "—", "Cash balance"]]) +
          (F.incomeByCat.length ? `<h3>Income by source</h3>` + (word ? "" : barChart(F.incomeByCat.slice(0, 8), "#3B6532", R)) + table(["Source", "Amount"], F.incomeByCat.map(([k, v]) => [k, R(v)]), [1]) : "") +
          (F.expenseByCat.length ? `<h3>Expenditure by category</h3>` + (word ? "" : barChart(F.expenseByCat.slice(0, 8), "#1F3864", R)) + table(["Category", "Amount"], F.expenseByCat.map(([k, v]) => [k, R(v)]), [1]) : "")
        : paras(`The financial position is reported from the Association's budget and management figures.${F.cash ? ` The cash balance is ${R(F.cash)}.` : ""}`) +
          kpis([[R(F.budget), "Annual budget"], [R(F.ytdIncA), `Income YTD (budget ${R(F.ytdIncB)})`], [R(F.ytdExpA), `Expenditure YTD (budget ${R(F.ytdExpB)})`], [F.cash ? R(F.cash) : "—", "Cash balance"]]);
      return H("finance") + body +
        (F.categories.length ? `<h3>Budget against actual</h3>` + table(["Category", "Budget", "Actual", "% used"], F.categories.map((c) => [c[0], R(c[1]), R(c[2]), `${pct(+c[2], +c[1])}%`]), [1, 2, 3]) : "") +
        kv([["Annual financial statements", F.afs ? `${F.afs[0]} — ${F.afs[1]}${F.afs[2] ? `, ${F.afs[2]}` : ""}${F.afs[3] ? `; approved by members ${longDate(F.afs[3])}` : ""}${F.afs[4] ? `; filed with the Department ${longDate(F.afs[4])}` : ""}` : "Not yet recorded"],
          ["Latest bank reconciliation", F.recon ? `${F.recon[0]} — ${F.recon[5]}${+F.recon[1] !== +F.recon[2] ? ` (difference ${R((+F.recon[1] || 0) - (+F.recon[2] || 0))})` : ", balanced"}` : ""],
          ["Payments to office bearers disclosed", F.memberPay.length ? `${R(F.memberPay.reduce((s, r) => s + (+r[3] || 0), 0))} (${F.memberPay.filter((r) => r[6]).length}/${F.memberPay.length} disclosed at the AGM)` : ""]]);
    },
    hr: () => H("hr") + paras(`The Association employs ${plural(f.staff.length, "staff member")}${f.vacancies.length ? `, with ${plural(f.vacancies.length, "vacant position")}` : ""}.${f.payroll ? ` The latest payroll (${f.payroll[0]}) covered ${f.payroll[1]} people at a gross cost of ${R(f.payroll[2])}.` : ""}`) +
      (f.staff.length ? table(["Name", "Position", "Employment", "Since"], f.staff.map((r) => [r[1], r[2], r[3], longDate(r[4])])) : ""),
    impact: () => { const I = f.impact; return H("impact") + paras("The Association measures its contribution to the livelihoods of its members and the wider community through the following indicators.") +
      kpis([[String(I.jobsThisYear || 0), "Jobs this year"], [String(I.jobsCumulative || 0), "Jobs (cumulative)"], [I.householdsTotal ? `${I.householdsBenefit || 0} of ${I.householdsTotal}` : String(I.householdsBenefit || 0), "Households benefiting"], [String(I.training || 0), "People trained"],
        [I.hectaresTotal ? `${(I.hectaresActive || 0).toLocaleString("en-ZA")} of ${I.hectaresTotal.toLocaleString("en-ZA")}` : String(I.hectaresActive || 0), "Hectares in productive use"], [R(I.revenue || 0), "Revenue generated"]]); },
    partners: () => { const act = f.partnerships.filter((p) => /active/i.test(p[5] || "")); return H("partners") +
      paras(`${act.length ? `The Association works with ${plural(act.length, "active partner")}.` : "Partnerships are being developed."}${f.markets.length ? ` ${plural(f.markets.length, "market or offtake arrangement")} ${f.markets.length === 1 ? "is" : "are"} recorded.` : ""} The Association engages the ${DEPT} through the Registrar of Communal Property Associations on compliance and support.`) +
      (f.partnerships.length ? table(["Partner", "Type", "Purpose", "Status"], f.partnerships.map((p) => [p[0], p[1], p[2], p[5]])) : ""); },
    challenges: () => H("challenges") + paras(N("challenges")),
    matters: () => H("matters") + paras(N("matters")),
    priorities: () => H("priorities") + paras(N("priorities")),
    requests: () => H("requests") + paras(N("requests")),
    appreciation: () => H("appreciation") + paras(N("appreciation")),
    annexures: () => { n++; toc.push([n, SEC.annexures]); return `${pb(word)}<h2>${n}. Annexures</h2>` +
      `<h3>Annexure A — Register of resolutions (period)</h3>` + table(["Ref.", "Date", "Meeting", "Decision", "Responsible", "Status"], f.resolutions.map((r) => [r[0], longDate(r[1]), r[2], r[3], r[4], r[6]])) +
      `<h3>Annexure B — Register of meetings (period)</h3>` + table(["Meeting", "Date", "Venue", "Quorum", "Attendance", "Minutes"], f.meetings.map((m) => [m[0], longDate(m[1]), m[2], m[3], m[4] ? String(m[4]) : "", m[5]]), [4]) +
      `<h3>Annexure C — Statutory returns register</h3>` + table(["Return", "Period", "Due", "Status", "Filed", "Dept. ref."], f.govReports.map((r) => [r[1], r[3], longDate(r[4]), r[5], longDate(r[6]), r[8]])); },
  };
  sel.forEach((k) => { try { out.push(S[k]()); } catch (err) { out.push(`<h2>${e(SEC[k])}</h2><p class="note">This section could not be prepared (${e(err.message || err)}).</p>`); } });

  const chair = x.chairName() || "", sec = x.secName() || "";
  const signers = cfg.style === "secretariat"
    ? [["Prepared by", sec, "Secretary", "secretary"], ["Noted by", chair, "Chairperson", "chair"]]
    : cfg.style === "chairperson" ? [["Signed", chair, "Chairperson", "chair"], ["Attested", sec, "Secretary", "secretary"]]
    : [["Chairperson", chair, "Chairperson", "chair"], ["Secretary", sec, "Secretary", "secretary"]];
  const nar = cfg.narrative || {};
  const signoff = `<div class="signoff"><h3 style="margin-top:22pt;">Adoption and signature</h3>
    <p>${e(nar.adoption || `This report was ${cfg.style === "secretariat" ? "tabled" : "adopted"} by the Executive Committee of ${cpa.name}${nar.resolution ? ` under resolution ${nar.resolution}` : ""}${nar.adopted_on ? ` on ${longDate(nar.adopted_on)}` : ""}.`)}</p>
    <table class="sig"><tr>${signers.map((s) => `<td class="space">${x.sigImg(s[3] === "chair" ? "chair" : "secretary", 46) || "&nbsp;"}</td>`).join("")}</tr>
      <tr>${signers.map((s) => `<td><div class="line"><b>${e(s[1] || "Name: ……………………………")}</b><br>${e(s[2])}${s[0] !== s[2] ? ` · ${e(s[0])}` : ""}<br>Date: ${e(longDate(nar.signed_on) || "………………")}</div></td>`).join("")}</tr></table></div>`;

  const logo = cpa.logoDataUrl ? `<img class="logo" src="${cpa.logoDataUrl}" alt="">` : "";
  const cover = `<div class="cover"><div>${logo}<div class="org">${e(cpa.name)}</div>
      <h1>${e(cfg.title)}</h1><div class="period">${e(period)}</div><div class="bar"></div>
      <div class="to"><b>Submitted to:</b>\n${e(aud.to)}</div></div>
    <div class="meta">${e(st.by)} · ${e(cpa.name)}${cpa.reg ? ` · Registration no. ${e(cpa.reg)}` : ""}${cpa.region ? ` · ${e(cpa.region)}` : ""}<br>Date of report: ${e(longDate(nar.signed_on || today()))}${opts.issued ? ` · Issued ${e(longDate(opts.issued))}` : ""}</div></div>`;
  const tocHtml = `<h2 style="border:0;">Contents</h2><div class="toc">${toc.map(([k, t]) => `<div><span class="k">${k}.</span><span>${e(t)}</span></div>`).join("")}<div><span class="k"></span><span>Adoption and signature</span></div></div>
    ${cfg.audience === "department" ? `<p class="note" style="margin-top:14pt;">${e(aud.salute)}, this report is submitted for your information in terms of the Communal Property Associations Act, 1996 (Act No. 28 of 1996).</p>` : ""}`;
  const body = `${opts.draft ? '<div class="draft">DRAFT</div>' : ""}${cover}${tocHtml}${pb(word)}${out.join("")}${signoff}
    <p class="note" style="margin-top:16pt;">Prepared from the registers of ${e(cpa.name)} on the CPA360™ platform. Figures reflect the records on the date of the report.</p>`;
  const head = word
    ? `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${e(cfg.title)}</title><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->`
    : `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${e(cfg.title)}</title>`;
  return `${head}<style>${docCss(x, word)}</style></head><body>${body}</body></html>`;
}

/* ===================================================================== UI ===== */
let LIST = null;
export function renderReportGenerator(host, x) {
  const e = esc0;
  host.innerHTML = `<div class="card" style="margin-bottom:16px;">
    <div class="card-head"><div><h3>CPA Report Generator</h3>
      <span class="hint">A complete, formal report on the Association for any period — written from the CPA's own registers, ready for the Minister, the Registrar, the AGM or funders. Choose a style:</span></div></div>
    <style>.rg-style{display:flex;flex-direction:column;align-items:flex-start;gap:4px;text-align:left;padding:14px 16px;border:1.5px solid var(--border);border-radius:12px;background:var(--surface);color:inherit;font:inherit;cursor:pointer;}
      .rg-style:hover{border-color:var(--brand,#1F3864);box-shadow:0 2px 10px rgba(20,32,58,.08);} .rg-style b{font-size:15px;} .rg-style span{font-size:12.5px;color:var(--ink-muted);line-height:1.45;} .rg-style em{font-style:normal;font-size:12px;font-weight:700;color:var(--brand,#1F3864);margin-top:4px;}</style>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;">
      ${Object.entries(STYLES).map(([k, s]) => `<button type="button" class="rg-style" data-rg-new="${k}"><b>${e(s.label)}</b><span>${e(s.blurb)}</span><em>Build report &rarr;</em></button>`).join("")}
    </div>
    <div id="rg-list" style="margin-top:14px;"><p class="hint">Loading saved reports…</p></div></div>`;
  host.querySelectorAll("[data-rg-new]").forEach((b) => (b.onclick = () => openBuilder(x, null, b.dataset.rgNew, () => renderReportGenerator(host, x))));
  const paintList = () => {
    const box = host.querySelector("#rg-list"); if (!box) return;
    if (!LIST || !LIST.length) { box.innerHTML = `<p class="hint" style="margin:0;">No reports yet. Drafts you save, and every report you issue, are kept here.</p>`; return; }
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Report</th><th>Style</th><th>Period</th><th>Status</th><th></th></tr></thead><tbody>${LIST.map((r, i) => `<tr>
      <td><b>${e(r.title)}</b><div class="hint">For ${e((AUDIENCES[r.audience] || {}).label || r.audience)}</div></td><td>${e((STYLES[r.style] || {}).label || r.style)}</td>
      <td class="mono" style="white-space:nowrap;">${e(r.period_from)} – ${e(r.period_to)}</td>
      <td>${r.status === "Issued" ? x.pill(`Issued ${e(day10(r.issued_at))}`, "good") : x.pill("Draft", "warning")}</td>
      <td style="white-space:nowrap;">${r.status === "Issued" ? `<button type="button" class="btn small primary" data-rg-view="${i}">Open issued copy</button> <button type="button" class="btn small" data-rg-dup="${i}">New version</button>`
        : `${x.CAN_EDIT ? `<button type="button" class="btn small primary" data-rg-edit="${i}">Continue</button> <button type="button" class="btn small danger" data-rg-del="${i}">Delete</button>` : ""}`}</td></tr>`).join("")}</tbody></table></div>`;
    box.querySelectorAll("[data-rg-edit]").forEach((b) => (b.onclick = () => openBuilder(x, LIST[+b.dataset.rgEdit], null, () => renderReportGenerator(host, x))));
    box.querySelectorAll("[data-rg-dup]").forEach((b) => (b.onclick = () => { const r = { ...LIST[+b.dataset.rgDup], id: null, status: "Draft", title: LIST[+b.dataset.rgDup].title + " (revised)" }; openBuilder(x, r, null, () => renderReportGenerator(host, x)); }));
    box.querySelectorAll("[data-rg-view]").forEach((b) => (b.onclick = async () => {
      const r = LIST[+b.dataset.rgView];
      try { const html = await x.repo.getCpaReportHtml(r.id); openDoc(x, html, false); } catch (err) { x.toast("Couldn't open: " + (err.message || err), true); }
    }));
    box.querySelectorAll("[data-rg-del]").forEach((b) => (b.onclick = () => { const r = LIST[+b.dataset.rgDel];
      x.confirmModal(`Delete the draft “${r.title}”?`, async () => { try { await x.repo.deleteCpaReport(r.id); LIST = LIST.filter((y) => y.id !== r.id); paintList(); } catch (err) { x.toast("Couldn't delete: " + (err.message || err), true); } }); }));
  };
  x.repo.listCpaReports(x.orgId).then((l) => { LIST = l; paintList(); }).catch((err) => { const box = host.querySelector("#rg-list"); if (box) box.innerHTML = `<p class="hint">Couldn't load saved reports: ${e(err.message || err)}</p>`; });
}

function openDoc(x, html, print) {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const w = window.open(url, "_blank");
  if (!w) { x.toast("Please allow pop-ups to open the report.", true); URL.revokeObjectURL(url); return; }
  if (print) w.addEventListener("load", () => setTimeout(() => w.print(), 300));
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function openBuilder(x, saved, style0, onChange) {
  const e = esc0, P0 = presets();
  const cfg = saved
    ? { id: saved.id, style: saved.style, audience: saved.audience, title: saved.title, from: saved.period_from, to: saved.period_to, sections: saved.sections && saved.sections.length ? saved.sections : defaultSections(saved.style, saved.audience), narrative: { ...(saved.narrative || {}) } }
    : { id: null, style: style0, audience: "department", from: P0.lastfy[0], to: P0.lastfy[1], sections: defaultSections(style0, "department"), narrative: {} };
  const autoTitle = () => `${STYLES[cfg.style].label} — ${(Object.values(P0).find((p) => p[0] === cfg.from && p[1] === cfg.to) || [, , `${longDate(cfg.from)} to ${longDate(cfg.to)}`])[2]}`;
  if (!cfg.title) cfg.title = autoTitle();
  let titleTouched = !!saved;
  const { scrim, close } = x.govModal(saved ? "Edit report" : `New ${STYLES[cfg.style].label}`, `<div id="rb"></div>`,
    `<button class="btn" data-act="close" type="button">Close</button>
     ${x.CAN_EDIT ? `<button class="btn" type="button" id="rb-save">Save draft</button>` : ""}
     <button class="btn" type="button" id="rb-prev">Preview</button>
     <button class="btn" type="button" id="rb-word">Download Word</button>
     <button class="btn" type="button" id="rb-print">Print / PDF</button>
     ${x.CAN_EDIT ? `<button class="btn primary" type="button" id="rb-issue">Issue final report</button>` : ""}`, 1040);
  const box = scrim.querySelector("#rb");
  const facts = () => gather(x, cfg.from, cfg.to);
  const count = (k, f) => ({ governance: `${f.meetings.length} meetings`, resolutions: `${f.resolutions.length} adopted`, members: `${f.members.total} members`, compliance: `${f.govReports.length} returns tracked`,
    admin: `${f.corr.length} letters`, land: `${f.pIssued.length} permits issued`, economic: `${f.projects.length} projects`, finance: f.fin.fromTxns ? `${f.fin.txns} transactions` : "budget figures", hr: `${f.staff.length} staff`,
    impact: f.impact.jobsThisYear ? `${f.impact.jobsThisYear} jobs` : "", partners: `${f.partnerships.length} partners`, annexures: "3 registers" }[k] || "");
  const paint = () => {
    const f = facts();
    const narrKeys = Object.keys(NARR).filter((k) => cfg.sections.includes(NARR[k][1]));
    box.innerHTML = `<style>.rb-grid{display:grid;grid-template-columns:minmax(260px,330px) 1fr;gap:18px;} @media(max-width:860px){.rb-grid{grid-template-columns:1fr;}}
      .rb-secs{margin:6px 0 12px;} .rb-secs h4{margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--ink-muted);}
      label.rb-sec{display:flex !important;gap:8px;align-items:flex-start;font-size:13px !important;padding:3px 0;margin:0 !important;text-transform:none !important;letter-spacing:0 !important;font-weight:400 !important;color:inherit !important;text-align:left !important;}
      label.rb-sec input{margin-top:2px;flex:none;} .rb-sec small{color:var(--ink-muted);margin-left:auto;white-space:nowrap;font-size:11.5px;}
      .rb-st{display:flex;gap:6px;flex-wrap:wrap;} .rb-st button{flex:1;min-width:90px;}</style>
    <div class="rb-grid"><div>
      <div class="field"><label>Report style</label><div class="rb-st">${Object.entries(STYLES).map(([k, s]) => `<button type="button" class="btn small${cfg.style === k ? " primary" : ""}" data-rb-style="${k}">${e(s.short)}</button>`).join("")}</div></div>
      <div class="field"><label for="rb-aud">Addressed to</label><select id="rb-aud">${Object.entries(AUDIENCES).map(([k, a]) => `<option value="${k}"${cfg.audience === k ? " selected" : ""}>${e(a.label)}</option>`).join("")}</select></div>
      <div class="field"><label for="rb-preset">Period</label><select id="rb-preset"><option value="">Custom dates</option>${Object.entries(P0).map(([k, p]) => `<option value="${k}"${p[0] === cfg.from && p[1] === cfg.to ? " selected" : ""}>${e(p[2])}</option>`).join("")}</select></div>
      <div style="display:flex;gap:8px;"><div class="field" style="flex:1;"><label for="rb-from">From</label><input id="rb-from" type="date" value="${e(cfg.from)}"></div><div class="field" style="flex:1;"><label for="rb-to">To</label><input id="rb-to" type="date" value="${e(cfg.to)}"></div></div>
      <div class="field"><label for="rb-title">Title</label><input id="rb-title" type="text" maxlength="160" value="${e(cfg.title)}"></div>
      <div class="rb-secs"><h4>Sections</h4>${SECTIONS.map(([k, t]) => `<label class="rb-sec"><input type="checkbox" data-rb-sec="${k}"${cfg.sections.includes(k) ? " checked" : ""}> <span>${e(t)}</span><small>${e(count(k, f))}</small></label>`).join("")}</div>
      <div class="field"><label for="rb-res">Adopted under resolution no. (optional)</label><input id="rb-res" type="text" value="${e(cfg.narrative.resolution || "")}"></div>
      <div style="display:flex;gap:8px;"><div class="field" style="flex:1;"><label for="rb-adopt">Adopted on</label><input id="rb-adopt" type="date" value="${e(cfg.narrative.adopted_on || "")}"></div><div class="field" style="flex:1;"><label for="rb-signed">Date signed</label><input id="rb-signed" type="date" value="${e(cfg.narrative.signed_on || "")}"></div></div>
      <p class="hint" style="margin:4px 0 0;">Signatures: ${e(x.chairName() || "Chairperson not set")} / ${e(x.secName() || "Secretary not set")} — from Governance → EXCO and the Brand Box signatures.</p>
    </div><div>
      <div class="card" style="background:var(--surface-2);margin-bottom:12px;padding:12px 14px;"><b>At a glance for this period</b>
        <div class="hint" style="margin-top:4px;line-height:1.7;">${e(f.members.total.toLocaleString("en-ZA"))} members (${pct(f.members.verified, f.members.total)}% verified) · ${f.meetings.length} meetings · ${f.resolutions.length} resolutions · ${f.govReports.filter(f.grDone).length}/${f.govReports.length} returns filed${f.grOverdue.length ? ` (${f.grOverdue.length} overdue)` : ""} · ${f.pIssued.length} permits issued · ${f.fin.fromTxns ? `${e(x.fmtR(f.fin.income))} in / ${e(x.fmtR(f.fin.expense))} out` : "finance from budget figures"}</div></div>
      <p class="hint" style="margin:0 0 8px;">The narrative below is drafted from the registers. Rewrite it in your own words — the numbered and bulleted style is kept in the document.</p>
      ${narrKeys.length ? narrKeys.map((k) => `<div class="field"><label for="rb-n-${k}" style="display:flex;justify-content:space-between;gap:8px;align-items:center;">${e(NARR[k][0])}<button type="button" class="linkbtn" data-rb-redraft="${k}">Re-draft from data</button></label>
        <textarea id="rb-n-${k}" data-rb-n="${k}" rows="${k === "message" ? 9 : 7}" style="width:100%;">${e(cfg.narrative[k] != null && String(cfg.narrative[k]).trim() ? cfg.narrative[k] : draft(k, f, cfg.style, cfg.audience))}</textarea></div>`).join("")
        : `<p class="hint">This combination has no free-text sections — every section is written from the registers.</p>`}
      <div id="rb-msg" class="hint"></div>
    </div></div>`;
    const $ = (s) => box.querySelector(s);
    box.querySelectorAll("[data-rb-style]").forEach((b) => (b.onclick = () => { read(); cfg.style = b.dataset.rbStyle; cfg.sections = defaultSections(cfg.style, cfg.audience); if (!titleTouched) cfg.title = autoTitle(); paint(); }));
    $("#rb-aud").onchange = (ev) => { read(); cfg.audience = ev.target.value; const want = cfg.audience === "department" && STYLES[cfg.style] && defaultSections(cfg.style, "department").includes("requests");
      cfg.sections = cfg.sections.filter((k) => k !== "requests"); if (want) cfg.sections.splice(Math.max(0, cfg.sections.indexOf("appreciation")), 0, "requests"); paint(); };
    $("#rb-preset").onchange = (ev) => { read(); const p = P0[ev.target.value]; if (p) { cfg.from = p[0]; cfg.to = p[1]; if (!titleTouched) cfg.title = autoTitle(); } paint(); };
    $("#rb-from").onchange = () => { read(); if (!titleTouched) cfg.title = autoTitle(); paint(); };
    $("#rb-to").onchange = () => { read(); if (!titleTouched) cfg.title = autoTitle(); paint(); };
    $("#rb-title").oninput = () => { titleTouched = true; };
    box.querySelectorAll("[data-rb-sec]").forEach((c) => (c.onchange = () => { read(); paint(); }));
    box.querySelectorAll("[data-rb-redraft]").forEach((b) => (b.onclick = () => { const k = b.dataset.rbRedraft; $("#rb-n-" + k).value = draft(k, facts(), cfg.style, cfg.audience); }));
  };
  const read = () => {
    const $ = (s) => box.querySelector(s); if (!$("#rb-from")) return;
    cfg.from = $("#rb-from").value || cfg.from; cfg.to = $("#rb-to").value || cfg.to;
    if (cfg.to < cfg.from) { const t = cfg.to; cfg.to = cfg.from; cfg.from = t; }
    cfg.title = $("#rb-title").value.trim() || cfg.title;
    cfg.sections = SECTIONS.map(([k]) => k).filter((k) => { const c = box.querySelector(`[data-rb-sec="${k}"]`); return c ? c.checked : cfg.sections.includes(k); });
    box.querySelectorAll("[data-rb-n]").forEach((t) => { const k = t.dataset.rbN; const d = draft(k, facts(), cfg.style, cfg.audience); cfg.narrative[k] = t.value.trim() === d.trim() ? "" : t.value; });
    cfg.narrative.resolution = $("#rb-res").value.trim(); cfg.narrative.adopted_on = $("#rb-adopt").value; cfg.narrative.signed_on = $("#rb-signed").value;
  };
  const msg = (t) => { const m = box.querySelector("#rb-msg"); if (m) m.textContent = t; };
  const save = async () => {
    read();
    const row = await x.repo.saveCpaReport(x.orgId, { id: cfg.id, style: cfg.style, audience: cfg.audience, title: cfg.title, period_from: cfg.from, period_to: cfg.to, sections: cfg.sections, narrative: cfg.narrative });
    cfg.id = row.id; if (LIST) { LIST = [row, ...LIST.filter((r) => r.id !== row.id)]; }
    return row;
  };
  const doc = (o) => { read(); return buildDocument(x, { ...cfg }, o); };
  paint();
  const q = (s) => scrim.querySelector(s);
  if (q("#rb-save")) q("#rb-save").onclick = async () => { try { await save(); x.toast("Draft saved."); msg("Draft saved."); if (onChange) onChange(); } catch (err) { msg("Couldn't save: " + (err.message || err)); } };
  q("#rb-prev").onclick = () => openDoc(x, doc({ draft: true }), false);
  q("#rb-print").onclick = () => openDoc(x, doc({ draft: !x.CAN_EDIT || true }), true);
  q("#rb-word").onclick = () => { x.downloadFile(`${cfg.title.replace(/[^\w\- ]+/g, "_").slice(0, 90)}.doc`, doc({ word: true }), "application/msword"); };
  if (q("#rb-issue")) q("#rb-issue").onclick = () => {
    read();
    x.confirmModal(`Issue “${cfg.title}” as final? The report is stored exactly as it is now (without the DRAFT mark) and can no longer be edited — you can still start a revised version from it.`, async () => {
      try {
        const row = await save();
        const html = buildDocument(x, { ...cfg }, { issued: today() });
        const issued = await x.repo.issueCpaReport(row.id, html, x.myName() || "");
        if (LIST) LIST = [issued, ...LIST.filter((r) => r.id !== issued.id)];
        close(); if (onChange) onChange();
        x.toast("Report issued — it opens for printing now.");
        openDoc(x, html, true);
        if (cfg.audience === "department" && x.offerDeptEmail) x.offerDeptEmail(cfg.title, cfg.from, cfg.to);
      } catch (err) { x.toast("Couldn't issue: " + (err.message || err), true); }
    });
  };
}
