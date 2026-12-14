/* ============================================================================
   repo.js — the Supabase data layer for the dashboard.
   Loads all 14 org-scoped tables into the flat `DATA` shape the dashboard's
   renderers expect, writes one section back at a time, and exposes a realtime
   subscription. RLS does the tenant + role enforcement; this file never checks.
   ============================================================================ */
import { supabase, FUNCTIONS_URL } from "./supabase.js";
import { orgLogoDataUrl } from "./orgs.js";

const num = (v) => (v == null || v === "" ? 0 : Number(v));
const nn = (v) => (v == null || v === "" ? null : v);

/* The row ids a loaded DATA was built from (plus rows this browser inserted into it) travel WITH that
   DATA, as D._seen. reconcile() only deletes ids in there, so a save can never remove a row its own
   data never showed — added by a colleague, another tab, or a save still in flight. It used to be one
   set for the whole browser: a background reload that was thrown away (it overlapped a save or an
   open edit window) still marked colleagues' new members as seen, and the next save deleted them. */
let LOADING = null;   // the _seen set of the loadOrg() building rows right now (that part is synchronous)
let SAVE_SEEN = null; // the _seen set of the DATA handed to saveSection() — read synchronously by reconcile()

/* Carry the DB row id on the array/object the dashboard hands back, so
   saveSection() can tell an edit from an insert. The dashboard ignores it. */
function tagArr(arr, row) {
  arr._id = row.id;
  if (LOADING) LOADING.add(row.id);
  // fingerprint of the row as loaded/saved — reconcile() skips rows that haven't changed
  Object.defineProperty(arr, "_orig", { value: JSON.stringify(arr), writable: true, configurable: true, enumerable: false });
  return arr;
}

/* PostgREST returns at most 1000 rows per request (Supabase's default), silently — so a CPA
   with more than 1000 members only ever saw the first 1000. pageAll() keeps asking for the
   next 1000 until a short page comes back. `make(from, to)` must return a query ordered by a
   unique key so pages never overlap. */
const PAGE = 1000;
async function pageAll(make) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await make(from, from + PAGE - 1);
    if (error) return { data: null, error };
    out.push(...(data || []));
    if (!data || data.length < PAGE) return { data: out, error: null };
  }
}
/* Like tagArr for records kept as objects (Tender Centre): the id stays out of the object's own fields so the
   change fingerprint (_orig) only covers the data. */
function tagRec(obj, row) {
  if (LOADING) LOADING.add(row.id);
  Object.defineProperty(obj, "_id", { value: row.id, writable: true, configurable: true, enumerable: false });
  Object.defineProperty(obj, "_orig", { value: JSON.stringify(obj), writable: true, configurable: true, enumerable: false });
  return obj;
}
function tagObj(obj, row) { if (LOADING) LOADING.add(row.id); return Object.defineProperty(obj, "_id", { value: row.id, enumerable: false }); }

/* Maturity bands are methodology, not per-org data — kept with the dashboard. */
export const BANDS = [
  ["Critical", "0 – 30", "Institutional control at risk; Gate 1 priorities outstanding."],
  ["Foundational", "31 – 50", "Basic control established; systems not yet consistent."],
  ["Developing", "51 – 70", "Core systems operating; institutionalisation in progress."],
  ["Consolidating", "71 – 85", "Systems institutionalised; focus shifts to productivity and enterprise."],
  ["Mature", "86 – 100", "Investment-ready; scalable enterprise systems in place."],
];

const EMPTY_BENE = { total: 0, verified: 0, pending: 0, disputed: 0, female: 0, male: 0, households: 0, succession: 0 };
const EMPTY_FIN = {
  annualBudget: 0, ytdIncomeBudget: 0, ytdIncomeActual: 0, ytdExpBudget: 0,
  ytdExpActual: 0, cashBalance: 0, cashMonths: [], cashTrend: [], categories: [],
};
const EMPTY_IMPACT = {
  jobsThisYear: 0, jobsCumulative: 0, hectaresActive: 0, hectaresTotal: 0,
  householdsBenefit: 0, householdsTotal: 0, revenue: 0, training: 0, jobsByYear: [],
};

/* ---------------------------------------------------------------- load ---- */
export async function loadOrg(orgId) {
  const sel = async (t, order) => {
    const first = await supabase.from(t).select("*").eq("org_id", orgId).order(order, { ascending: true }).range(0, PAGE - 1);
    if (first.error || !first.data || first.data.length < PAGE) return first;
    // a full page means there may be more: re-read everything with a unique tie-break so pages can't overlap
    return pageAll((a, b) => supabase.from(t).select("*").eq("org_id", orgId)
      .order(order, { ascending: true }).order("id", { ascending: true }).range(a, b));
  };
  const results = await Promise.all([
    supabase.from("orgs").select("*").eq("id", orgId).single(),
    sel("gates", "n"),
    sel("stage_reviews", "flagged_at"),
    sel("score_domains", "sort"),
    sel("score_criteria", "sort"),
    sel("committee", "sort"),
    sel("gov_committees", "sort"),
    sel("gov_resolutions", "sort"),
    sel("gov_meetings", "sort"),
    sel("gov_coi", "sort"),
    sel("gov_calendar", "sort"),
    sel("gov_reports", "sort"),
    sel("gov_contacts", "sort"),
    sel("admin_correspondence", "sort"),
    sel("admin_doa", "sort"),
    sel("admin_policies", "sort"),
    sel("admin_records", "sort"),
    sel("hr_staff", "sort"),
    sel("hr_positions", "sort"),
    sel("hr_payroll", "sort"),
    sel("actions", "created_at"),
    sel("masterfile_sections", "sort"),
    supabase.from("beneficiary_figures").select("*").eq("org_id", orgId).maybeSingle(),
    sel("beneficiaries", "sort"),
    sel("households", "sort"),
    sel("succession_cases", "sort"),
    sel("beneficiary_disputes", "sort"),
    sel("land_portions", "sort"),
    sel("land_leases", "sort"),
    sel("land_allocations", "sort"),
    sel("movable_assets", "sort"),
    sel("permits", "sort"),
    sel("infrastructure", "sort"),
    sel("asset_maintenance", "sort"),
    sel("prod_enterprises", "sort"),
    sel("prod_water", "sort"),
    sel("prod_records", "sort"),
    supabase.from("finance_figures").select("*").eq("org_id", orgId).maybeSingle(),
    sel("budget_categories", "sort"),
    sel("fin_transactions", "sort"),
    sel("proc_suppliers", "sort"),
    sel("proc_requisitions", "sort"),
    sel("proc_purchase_orders", "sort"),
    sel("fin_payments", "sort"),
    sel("fin_bills", "sort"),
    sel("fin_quotes", "sort"),
    sel("fin_contracts", "sort"),
    sel("fin_grn", "sort"),
    sel("fin_afs", "sort"),
    sel("fin_member_pay", "sort"),
    sel("fin_bank_recon", "sort"),
    sel("fin_close", "sort"),
    sel("projects", "sort"),
    sel("markets", "sort"),
    sel("partnerships", "sort"),
    sel("revenue_streams", "sort"),
    supabase.from("impact_figures").select("*").eq("org_id", orgId).maybeSingle(),
    pageAll((a, b) => supabase.from("documents").select("section, ref_id").eq("org_id", orgId).order("id", { ascending: true }).range(a, b)),
    pageAll((a, b) => supabase.from("bene_wishes").select("id, beneficiary_id, wish_year, created_at").eq("org_id", orgId)
      .eq("wish_year", new Date().getFullYear()).order("id", { ascending: true }).range(a, b)),
    supabase.from("death_notices").select("id, beneficiary_id, member_name, created_at").eq("org_id", orgId).eq("status", "pending").order("created_at", { ascending: true }),
    sel("beneficiary_applications", "sort"),
    sel("tenders", "sort"),
    sel("tender_bids", "sort"),
  ]);
  const bad = results.find((r) => r.error);
  if (bad) throw bad.error;
  const [org, gates, stageReviews, domains, criteria, committee, govComm, govRes, govMeet, govCoi,
         govCal, govReports, govContacts, adCorr, adDoa, adPol, adRec, hrStaff, hrPos, hrPay,
         actions, mf, bene, beneReg, households, succession, beneDisputes,
         land, leases,
         allocations, movable, permits, infra, maint, prodEnt, prodWater, prodRec,
         fin, cats, finTxn, procSup, procReq, procPo,
         finPay, finBills, finQuotes, finContracts, finGrn, finAfs, finMemberPay, finBankRecon, finClose,
         projects, markets, partnerships, revenue, impact, docs, wishes, deathNotices, applications, tenders, tenderBids] =
    results.map((r) => r.data);
  const intakeNew = await countNewIntake(orgId);     // documents members sent through the submission link, waiting for review (never fatal)

  // { section: { ref_id-or-"_": count } } — drives the paperclip badges
  const docCounts = {};
  for (const d of docs || []) {
    (docCounts[d.section] ||= {});
    const k = d.ref_id || "_";
    docCounts[d.section][k] = (docCounts[d.section][k] || 0) + 1;
  }

  const f = fin || {};
  const i = impact || {};
  const logoDataUrl = org.logo_path ? await orgLogoDataUrl(org.logo_path).catch(() => null) : null;

  // From here to the return there is no await, so LOADING can't pick up another load's rows.
  const seen = new Set();
  LOADING = seen;
  try {
  const D = {
    cpa: {
      name: org.name, reg: org.registration || "", region: org.region || "",
      established: org.established || "", landExtent: num(org.land_extent_ha),
      portions: num(org.portions), members: num(org.members_count),
      brandPrimary: org.brand_primary || "", brandSecondary: org.brand_secondary || "",
      brandFooter: org.brand_footer || "", logoDataUrl,
      chairSig: org.chair_signature || "", secretarySig: org.secretary_signature || "",
    },
    gates: (gates || []).map((g) => tagObj({ n: g.n, name: g.name, state: g.state, updated_at: g.updated_at }, g)),
    stageReviews: (stageReviews || []).map((r) => tagObj({
      from_stage: r.from_stage, to_stage: r.to_stage, status: r.status, flagged_detail: r.flagged_detail,
      flagged_at: r.flagged_at, decided_at: r.decided_at, decision_note: r.decision_note,
    }, r)),
    score: {
      domains: (domains || []).map((d) => tagObj(
        { name: d.name, weight: num(d.weight), achieved: num(d.achieved), detailed: !!d.detailed }, d)),
      criteria: (criteria || []).map((c) => tagObj(
        { domain: c.domain, name: c.name, weight: num(c.weight), achieved: num(c.achieved),
          note: c.note || "", locked: !!c.locked }, c)),
      bands: BANDS,
    },
    committee: (committee || []).map((r) => tagArr([r.role, r.name, r.term || "", r.body || "EXCO"], r)),
    admin: {
      correspondence: (adCorr || []).map((r) => tagArr(
        [r.ref || "", r.direction, r.corr_date || "", r.party || "", r.subject, r.channel || "", r.response_due || "", r.owner || "", r.status], r)),
      doa: (adDoa || []).map((r) => tagArr(
        [r.fn, r.category || "", r.threshold_text || "", r.approver || "", r.secondary_approver || "", r.board_ref || ""], r)),
      policies: (adPol || []).map((r) => tagArr(
        [r.title, r.category || "", r.version || "", r.adopted_on || "", r.review_due || "", r.owner || "", r.status], r)),
      records: (adRec || []).map((r) => tagArr(
        [r.series, r.description || "", r.medium, r.location || "", r.custodian || "", r.retention || "", r.status], r)),
    },
    hr: {
      staff: (hrStaff || []).map((r) => tagArr(
        [r.ref || "", r.full_name, r.position || "", r.employment_type, r.start_date || "", r.reports_to || "", r.salary_band || "", r.status], r)),
      positions: (hrPos || []).map((r) => tagArr(
        [r.title, r.department || "", r.reports_to || "", r.incumbent || "", num(r.headcount), r.status], r)),
      payroll: (hrPay || []).map((r) => tagArr(
        [r.period, num(r.headcount), num(r.gross), num(r.deductions), num(r.net), r.paye_ref || "", r.uif_ref || "", r.status], r)),
    },
    governance: {
      committees: (govComm || []).map((r) => tagArr(
        [r.name, r.mandate || "", r.chair || "", num(r.members_count), r.cadence || "", r.status], r)),
      resolutions: (govRes || []).map((r) => tagArr(
        [r.ref || "", r.res_date || "", r.meeting || "", r.decision || "", r.responsible || "", r.due_date || "", r.status], r)),
      meetings: (govMeet || []).map((r) => tagArr(
        [r.kind, r.meeting_date || "", r.venue || "", r.quorum || "", num(r.attendance), r.minutes_status, r.notes || ""], r)),
      coi: (govCoi || []).map((r) => tagArr(
        [r.member, r.position || "", r.interest || "", r.nature || "", r.declared_on || "", r.status], r)),
      calendar: (govCal || []).map((r) => tagArr(
        [r.item, r.category, r.due_date || "", r.recurrence || "", r.responsible || "", r.status], r)),
      reports: (govReports || []).map((r) => tagArr(
        [r.report_type || "custom", r.title, r.category || "Statutory", r.period || "", r.due_date || "", r.status || "Not Started",
         r.submitted_on || "", r.submitted_via || "", r.reference_no || "", r.dept_email || "", r.meeting_platform || "",
         r.meeting_at || "", r.meeting_url || "", Array.isArray(r.activity) ? r.activity : [], r.notes || ""], r)),
      contacts: (govContacts || []).map((r) => tagArr(
        [r.name, r.office || "", r.email || "", r.phone || "", r.notes || ""], r)),
    },
    actions: (actions || []).map((r) =>
      tagArr([r.ref || "", r.category || "", r.description || "", r.owner || "", r.due_date || "", r.status], r)),
    masterFile: (mf || []).map((r) =>
      tagArr([r.section_no || "", r.name || "", r.doc_count_label || "", num(r.completeness_pct)], r)),
    beneficiary: bene
      ? { total: num(bene.total), verified: num(bene.verified), pending: num(bene.pending),
          disputed: num(bene.disputed), female: num(bene.female), male: num(bene.male),
          households: num(bene.households), succession: num(bene.succession) }
      : { ...EMPTY_BENE },
    wishes: (wishes || []).map((w) => ({ id: w.id, beneficiary_id: w.beneficiary_id, year: w.wish_year, at: w.created_at })),
    deathNotices: (deathNotices || []).map((n) => ({ id: n.id, beneficiary_id: n.beneficiary_id, name: n.member_name, at: n.created_at })),
    intakeNew,
    beneficiaryCentre: {
      register: (beneReg || []).map((r) => tagArr(
        [r.ref || "", r.full_name, r.gender || "", r.dob || "", r.id_masked || "", r.household_ref || "",
         r.contact || "", r.joined_on || "", r.status, r.verification, r.notes || "", r.household_role || "", r.verified_on || "",
         r.wish_optout === true, r.parent_ref || "", r.marital_status || "", r.address || ""], r)),
      households: (households || []).map((r) => tagArr(
        [r.ref || "", r.family_representative || "", r.odi_name || "", r.odi_id || "",
         r.descendant1_name || "", r.descendant1_id || "", r.descendant2_name || "", r.descendant2_id || "",
         r.descendant3_name || "", r.descendant3_id || "", r.descendant4_name || "", r.descendant4_id || "",
         r.status, r.resident !== false,
         r.head_id_number || "", r.head_phone || "", r.head_address || "", r.verification_status || "Pending",
         r.date_registered || "", r.last_reviewed_date || "", r.land_site_ref || "", r.benefit_basis || "",
         !!r.dispute_flag, r.dispute_ref || "",
         r.descendant5_name || "", r.descendant5_id || "", r.descendant6_name || "", r.descendant6_id || "",
         r.descendant7_name || "", r.descendant7_id || ""], r)),
      succession: (succession || []).map((r) => tagArr(
        [r.deceased_ref || "", r.deceased_name, r.date_of_death || "", r.successor_name || "", r.relationship || "",
         r.lodged_on || "", r.status, r.notes || ""], r)),
      disputes: (beneDisputes || []).map((r) => tagArr(
        [r.ref || "", r.dtype, r.parties || "", r.description || "", r.raised_on || "", r.status, r.resolution || ""], r)),
      applications: (applications || []).map((r) => tagArr(
        [r.ref || "", r.family_name, r.applicant_name || "", r.applicant_id || "", r.contact || "", r.address || "",
         r.claimed_odi || "", r.household_ref || "", r.relationship || "", r.members_count ?? "", r.lodged_on || "",
         Array.isArray(r.evidence) ? r.evidence : [], r.status, r.decision_on || "", r.decision_ref || "", r.notes || "",
         Array.isArray(r.people) ? r.people : []], r)),
    },
    assets: {
      land: (land || []).map((r) => tagArr([r.portion, r.primary_use || "", num(r.extent_ha), r.lease || "", r.status], r)),
      leases: (leases || []).map((r) => tagArr(
        [r.party, r.portion || "", r.land_use || "", num(r.area_ha), r.start_date || "", r.end_date || "", num(r.rental), r.status], r)),
      allocations: (allocations || []).map((r) => tagArr(
        [r.beneficiary, r.portion || "", r.purpose || "", num(r.area_ha), r.allocated_on || "", r.agreement_ref || "", r.status], r)),
      movable: (movable || []).map((r) => tagArr([r.asset_class, num(r.item_count), r.condition || "",
        r.category || "", r.asset_no || "", r.make || "", r.model || "", r.serial_no || "", r.location || "", r.custodian || "",
        r.purchase_date || "", r.cost == null ? "" : num(r.cost), r.supplier || "", r.warranty_until || "", r.status || "", r.notes || ""], r)),
      permits: (permits || []).map((r) => permitMeta(tagArr(permitArr(r), r), r)),
      infrastructure: (infra || []).map((r) => tagArr(
        [r.name, r.itype, r.location || "", num(r.install_year), num(r.value), r.condition, r.status, r.notes || ""], r)),
      maintenance: (maint || []).map((r) => tagArr(
        [r.asset, r.asset_kind, r.task, r.scheduled_date || "", r.completed_date || "", num(r.cost), r.responsible || "", r.status, r.notes || ""], r)),
    },
    productivity: {
      enterprises: (prodEnt || []).map((r) => tagArr(
        [r.etype, r.name, r.portion || "", num(r.area_ha), r.units || "", r.manager || "", r.status, r.notes || ""], r)),
      water: (prodWater || []).map((r) => tagArr(
        [r.name, r.source, num(r.allocation_m3), num(r.usage_m3), r.licence_ref || "", r.status, r.notes || ""], r)),
      records: (prodRec || []).map((r) => tagArr(
        [r.rtype, r.enterprise || "", r.period || "", r.description, num(r.quantity), r.unit || "", num(r.amount)], r)),
    },
    finance: {
      annualBudget: num(f.annual_budget), ytdIncomeBudget: num(f.ytd_income_budget),
      ytdIncomeActual: num(f.ytd_income_actual), ytdExpBudget: num(f.ytd_exp_budget),
      ytdExpActual: num(f.ytd_exp_actual), cashBalance: num(f.cash_balance),
      cashMonths: f.cash_months || [], cashTrend: (f.cash_trend || []).map(Number),
      categories: (cats || []).map((r) => tagArr([r.name, num(r.budget), num(r.actual)], r)),
    },
    finProc: {
      transactions: (finTxn || []).map((r) => tagArr(
        [r.txn_date || "", r.description, r.category || "", r.ttype, num(r.amount), r.method || "", r.reference || "", !!r.reconciled], r)),
      suppliers: (procSup || []).map((r) => tagArr(
        [r.name, r.category || "", r.contact || "", r.reg_no || "", r.tax_clearance, r.bee_level || "", r.status], r)),
      requisitions: (procReq || []).map((r) => tagArr(
        [r.ref || "", r.req_date || "", r.description, r.category || "", num(r.amount), r.requested_by || "", r.approved_by || "", r.status], r)),
      pos: (procPo || []).map((r) => tagArr(
        [r.ref || "", r.po_date || "", r.supplier || "", r.description, num(r.amount), r.requisition_ref || "", r.status], r)),
      payments: (finPay || []).map((r) => tagArr(
        [r.pay_date || "", r.payee, r.description || "", num(r.amount), r.method || "", r.po_ref || "", r.reference || "", r.status], r)),
      bills: (finBills || []).map((r) => tagArr(
        [r.ref || "", r.bill_type || "Other", r.provider || "", r.account_number || "", r.bill_date || "", r.due_date || "",
         num(r.amount), num(r.amount_paid), r.status || "Outstanding", r.notes || "", r.created_at || ""], r)),
      quotes: (finQuotes || []).map((r) => tagArr(
        [r.requisition_ref || "", r.description, r.supplier || "", num(r.amount), r.quote_date || "", !!r.selected, r.notes || ""], r)),
      contracts: (finContracts || []).map((r) => tagArr(
        [r.ref || "", r.party, r.purpose || "", r.contract_type || "", r.start_date || "", r.end_date || "",
         num(r.value), r.renewal || "", r.status || "Active", r.notes || ""], r)),
      grn: (finGrn || []).map((r) => tagArr(
        [r.ref || "", r.po_ref || "", r.description, r.received_date || "", r.received_by || "",
         r.condition || "Good", r.discrepancy || "", r.status || "Received", r.notes || ""], r)),
      afs: (finAfs || []).map((r) => tagArr(
        [r.financial_year, r.status || "Draft", r.auditor || "", r.date_approved_members || "",
         r.date_filed_dalrrd || "", r.date_filed_cipc || "", r.notes || ""], r)),
      memberPay: (finMemberPay || []).map((r) => tagArr(
        [r.member_name, r.role || "", r.payment_type || "Sitting Allowance", num(r.amount), r.period || "",
         r.resolution_ref || "", !!r.disclosed_agm, r.notes || ""], r)),
      bankRecon: (finBankRecon || []).map((r) => tagArr(
        [r.period, num(r.bank_balance), num(r.book_balance), r.prepared_by || "", r.reviewed_by || "", r.status || "Draft", r.notes || ""], r)),
      close: (finClose || []).map((r) => tagArr(
        [r.period, !!r.journals_posted, !!r.accruals_done, !!r.bank_rec_done, !!r.reports_issued,
         r.signed_off_by || "", r.sign_off_date || "", r.notes || ""], r)),
    },
    projects: (projects || []).map((r) => tagArr(
      [r.name, r.stage || "", num(r.budget), num(r.spent), num(r.progress_pct), r.status,
       r.business_case || "None", r.funder || "", num(r.cofunding), num(r.readiness), r.impact || "Medium"], r)),
    commercial: {
      markets: (markets || []).map((r) => tagArr(
        [r.commodity, r.buyer || "", r.channel || "", r.volume || "", r.price_basis || "", r.agreement, r.status, r.notes || ""], r)),
      partnerships: (partnerships || []).map((r) => tagArr(
        [r.partner, r.ptype, r.purpose || "", r.start_date || "", r.end_date || "", r.status, r.notes || ""], r)),
      revenue: (revenue || []).map((r) => tagArr(
        [r.stream, r.source, num(r.annual_amount), !!r.recurring, r.status, r.notes || ""], r)),
    },
    impact: {
      jobsThisYear: num(i.jobs_this_year), jobsCumulative: num(i.jobs_cumulative),
      hectaresActive: num(i.hectares_active), hectaresTotal: num(i.hectares_total),
      householdsBenefit: num(i.households_benefit), householdsTotal: num(i.households_total),
      revenue: num(i.revenue), training: num(i.training),
      jobsByYear: i.jobs_by_year || [],
    },
    tenders: {
      list: (tenders || []).map((r) => tagRec({
        no: r.tender_no || "", title: r.title, scope: r.scope || "", category: r.category || "Goods", commodity: r.commodity || "",
        budgetCat: r.budget_category || "", estValue: r.est_value == null ? "" : num(r.est_value), method: r.method || "",
        prefSystem: r.pref_system || "80/20", funcThreshold: num(r.func_threshold), briefing: r.briefing || "None",
        briefingAt: r.briefing_at || "", briefingVenue: r.briefing_venue || "", advertisedOn: r.advertised_on || "", advertMedia: r.advert_media || "",
        closingAt: r.closing_at || "", closingVenue: r.closing_venue || "", validityDays: num(r.validity_days) || 90, stage: r.stage || "T01",
        bscRef: r.bsc_ref || "", bscDate: r.bsc_date || "", becDate: r.bec_date || "", bacRef: r.bac_ref || "", bacDate: r.bac_date || "",
        awardBidId: r.award_bid_id || "", awardValue: r.award_value == null ? "" : num(r.award_value), awardDate: r.award_date || "",
        objectionEnds: r.objection_ends || "", poRef: r.po_ref || "", contractRef: r.contract_ref || "", contractStart: r.contract_start || "", contractEnd: r.contract_end || "",
        delivery: r.delivery || "", enquiries: r.enquiries || "",
        requirements: Array.isArray(r.requirements) ? r.requirements : [], funcCriteria: Array.isArray(r.func_criteria) ? r.func_criteria : [],
        goals: Array.isArray(r.goals) ? r.goals : [], activity: Array.isArray(r.activity) ? r.activity : [], notes: r.notes || "",
      }, r)),
      bids: (tenderBids || []).map((r) => tagRec({
        tenderId: r.tender_id, bidder: r.bidder, csd: r.csd_no || "", taxPin: r.tax_pin || "", taxStatus: r.tax_status || "Not checked",
        bbbee: r.bbbee_level || "", cipc: r.cipc_no || "", contact: r.contact || "", price: r.price == null ? "" : num(r.price),
        receivedAt: r.received_at || "", late: !!r.late, docs: r.docs || {}, adminOk: r.admin_ok == null ? null : !!r.admin_ok,
        funcScores: r.func_scores || {}, goalPoints: r.goal_points || {}, outcome: r.outcome || "Received", notes: r.notes || "",
      }, r)),
    },
    _docCounts: docCounts,
  };
  Object.defineProperty(D, "_seen", { value: seen, enumerable: false });
  return D;
  } finally { LOADING = null; }
}

/* ------------------------------------------------------------ documents ---- */
const BUCKET = "cpa-docs";

export async function listDocs(orgId, section, refId) {
  let q = supabase.from("documents").select("*").eq("org_id", orgId).eq("section", section);
  q = refId == null ? q.is("ref_id", null) : q.eq("ref_id", String(refId));
  const { data, error } = await q.order("uploaded_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

/** Every document in a section across all its ref_ids, newest first (e.g. all member photos in one request). */
export async function listDocsBySection(orgId, section) {
  const { data, error } = await pageAll((a, b) => supabase.from("documents").select("*")
    .eq("org_id", orgId).eq("section", section)
    .order("uploaded_at", { ascending: false }).order("id", { ascending: true }).range(a, b));
  if (error) throw error;
  return data || [];
}

export async function uploadDoc(orgId, section, refId, file, extra) {
  const safe = (file.name || "file").replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  const path = `${orgId}/${section}/${crypto.randomUUID()}-${safe}`;
  const up = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  });
  if (up.error) throw up.error;
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase.from("documents").insert({
    org_id: orgId, section, ref_id: refId == null ? null : String(refId),
    name: file.name, path, size: file.size, mime: file.type || null, uploaded_by: user?.id || null,
    ...(extra || {}),
  }).select().single();
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]).catch(() => {});
    throw error;
  }
  return data;
}

export async function recentDocs(orgId, n = 6) {
  return supabase.from("documents").select("section, name, uploaded_at")
    .eq("org_id", orgId).order("uploaded_at", { ascending: false }).limit(n);
}

export async function docUrl(path) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600, { download: true });
  if (error) throw error;
  return data.signedUrl;
}

/* Inline preview — unlike docUrl(), no forced download, so an <img>/<video>/
   <audio> can render it directly (browse without opening or downloading). */
export async function docPreviewUrl(path) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

/** Batched version of docPreviewUrl for a gallery grid — one round trip
    instead of one per tile. Returns a Map<path, signedUrl>; a path whose
    signing failed is simply absent from the map. */
export async function docPreviewUrls(paths) {
  const map = new Map();
  const unique = [...new Set(paths)];
  if (!unique.length) return map;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(unique, 3600);
  if (error) throw error;
  (data || []).forEach((d) => { if (d.signedUrl && !d.error) map.set(d.path, d.signedUrl); });
  return map;
}

/* ---------------------------------------------------------------- intake --- */
/* Beneficiaries → Intake: what members sent through the CPA's submission link (see intake-submit).
   The files are ordinary `documents` rows in section "intake" (ref_id = the submission id). */
export async function loadIntake(orgId) {
  const [link, subs, docs] = await Promise.all([
    supabase.from("intake_links").select("*").eq("org_id", orgId).maybeSingle(),
    supabase.from("intake_submissions").select("*").eq("org_id", orgId).order("created_at", { ascending: false }).limit(400),
    listDocsBySection(orgId, "intake"),
  ]);
  for (const r of [link, subs]) if (r.error) throw r.error;
  const byId = new Map();
  docs.forEach((d) => { if (!byId.has(d.ref_id)) byId.set(d.ref_id, []); byId.get(d.ref_id).push(d); });
  byId.forEach((arr) => arr.sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true })));
  return { link: link.data || null, subs: subs.data || [], docs: byId };
}
/** Create the CPA's link, switch it on/off, or replace its code (the old link stops working). */
export async function saveIntakeLink(orgId, patch) {
  const { data, error } = await supabase.from("intake_links").upsert({ org_id: orgId, ...patch }, { onConflict: "org_id" }).select().single();
  if (error) throw error;
  return data;
}
export async function reviewIntake(id, patch) {
  const { data: { user } } = await supabase.auth.getUser();
  const { data, error } = await supabase.from("intake_submissions").update({ ...patch, reviewed_by: user?.id || null, reviewed_at: new Date().toISOString() }).eq("id", id).select().single();
  if (error) throw error;
  return data;
}
export async function updateIntake(id, patch) {
  const { data, error } = await supabase.from("intake_submissions").update(patch).eq("id", id).select().single();
  if (error) throw error;
  return data;
}
/** Re-file documents (their file stays where it is; only the section / owner changes). */
export async function moveDocs(docs, section, refId) {
  const ids = docs.map((d) => d.id);
  if (!ids.length) return;
  const { error } = await supabase.from("documents").update({ section, ref_id: String(refId) }).in("id", ids);
  if (error) throw error;
}
/* ------------------------------------- birthday poster → phone (WhatsApp Status) --- */
/** Stores the finished poster picture(s) privately under the CPA's folder and returns a short code the phone page
 *  (poster.html#c=<code>) uses to fetch them for 12 hours. See the poster-share Edge Function. */
export async function sharePosterToPhone(orgId, blobs, caption) {
  const ABC = "abcdefghijklmnopqrstuvwxyz0123456789", rnd = crypto.getRandomValues(new Uint8Array(14));
  let code = "";
  for (const x of rnd) code += ABC[x % ABC.length];
  const paths = [];
  try {
    for (let i = 0; i < blobs.length; i++) {
      const path = `${orgId}/birthday-posters/${code}-${i + 1}.png`;
      const up = await supabase.storage.from(BUCKET).upload(path, blobs[i], { contentType: "image/png", upsert: false });
      if (up.error) throw up.error;
      paths.push(path);
    }
    const out = await callFn("poster-share", { action: "create", org_id: orgId, code, paths, caption: caption || "" });
    return { code, expires_at: out.expires_at };
  } catch (e) {
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths).catch(() => {});
    throw e;
  }
}

/* ------------------------------------------------- daily birthday reminder --- */
export async function loadReminder(orgId) {
  const [r, w] = await Promise.all([
    supabase.from("birthday_reminders").select("*").eq("org_id", orgId).maybeSingle(),
    supabase.from("integrations").select("status").eq("org_id", orgId).eq("provider", "whatsapp").maybeSingle(),
  ]);
  if (r.error) throw r.error;
  return { row: r.data || null, waConnected: !!(w.data && w.data.status === "connected") };
}
export async function saveReminder(orgId, patch) {
  const { data, error } = await supabase.from("birthday_reminders").upsert({ org_id: orgId, ...patch }, { onConflict: "org_id" }).select().single();
  if (error) throw error;
  return data;
}
/** Sends the reminder right now (even if nobody has a birthday) so the CPA can check the channels work. */
export const testReminder = (orgId) => callFn("birthday-reminder", { action: "test", org_id: orgId });

export async function countNewIntake(orgId) {
  const { count, error } = await supabase.from("intake_submissions").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "new");
  if (error) return 0;
  return count || 0;
}

/* ---------------------------------------------------------- permit email --- */
/* Emails a generated document (the issued permit) to an applicant via the
   send-permit-email Edge Function. Throws with the function's own error
   message on failure — including the clear "not configured yet" message
   when the project has no RESEND_API_KEY secret set, so the caller can
   surface that directly rather than pretending the email went out. */
export async function sendPermitEmail({ orgId, to, subject, html, filename, fileBase64 }) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("your session expired — sign in again");
  const res = await fetch(`${FUNCTIONS_URL}/send-permit-email`, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ org_id: orgId, to, subject, html, filename, file_base64: fileBase64 }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `send failed (${res.status})`);
  return out;
}

/* ------------------------------------------------ permits & licences --- *
 * A permit row is a positional array (see permits.js → P for the index of every field). */
export function permitArr(r) {
  return [r.name || "", r.valid_until || "", r.status || "Not Started",
    r.commodity || "Other", r.applicant_name || "", r.applicant_email || "", r.site_ref || "",
    r.species || "", r.quantity || "", r.purpose || "", r.workflow_stage || "Not Started",
    r.permit_number || "", r.decision_notes || "", r.email_sent_at || "",
    r.direction || "Issued", r.permit_type || "", r.application_ref || "", r.submitted_via || "", r.submitted_at || "",
    r.applicant_type || "", r.applicant_phone || "", r.applicant_id_masked || "", r.company_name || "", r.member_ref || "",
    r.valid_from || "", r.valid_to || "", r.fee_amount == null ? "" : num(r.fee_amount), r.fee_status || "",
    r.receipt_no || "", r.paid_on || "", r.conditions || "", r.issued_on || "", r.decided_on || "", r.decided_by || "",
    r.inspection_date || "", r.inspection_notes || "", r.inspector || "", r.renewal_of || "", r.location_detail || "",
    r.method_statement || "", r.transport || "", r.buyer || "", r.issuing_authority || "", r.responsible || ""];
}
/** Extra permit facts kept beside the positional row (not saved by reconcile; written by their own calls below):
 *  _vt the private code of the digital permit (permit.html#v=…), _sentAt/_sentVia when the permit was sent to the
 *  holder, _stageAt when the current stage began (set by a database trigger), _screen the screening checklist. */
export function permitMeta(arr, r) {
  arr._vt = r.verify_token || ""; arr._sentAt = r.holder_sent_at || ""; arr._sentVia = r.holder_sent_via || "";
  arr._stageAt = r.stage_changed_at || r.submitted_at || ""; arr._screen = r.screening && typeof r.screening === "object" ? r.screening : {};
  if ("compartment_id" in r) arr._comp = r.compartment_id || "";
  return arr;
}
export async function getPermitMeta(permitId) {
  const { data, error } = await supabase.from("permits").select("verify_token, holder_sent_at, holder_sent_via, stage_changed_at, screening, compartment_id").eq("id", permitId).maybeSingle();
  if (error) throw error;
  return data;
}
export async function savePermitScreening(permitId, screening) {
  const { error } = await supabase.from("permits").update({ screening }).eq("id", permitId);
  if (error) throw error;
}
export async function markPermitSent(permitId, via) {
  const at = new Date().toISOString();
  const { error } = await supabase.from("permits").update({ holder_sent_at: at, holder_sent_via: via }).eq("id", permitId);
  if (error) throw error;
  return at;
}
export async function countPermitDocs(permitId) {
  const { count, error } = await supabase.from("documents").select("id", { count: "exact", head: true }).eq("section", "permit-application").eq("ref_id", String(permitId));
  if (error) throw error;
  return count || 0;
}
export async function getPermitSettings(orgId) {
  const { data } = await supabase.from("permit_settings").select("payment_instructions, approver").eq("org_id", orgId).maybeSingle();
  return data || { payment_instructions: "", approver: "EXCO / Land Committee" };
}
export async function savePermitSettings(orgId, patch) {
  const { error } = await supabase.from("permit_settings").upsert({ org_id: orgId, ...patch }, { onConflict: "org_id" });
  if (error) throw error;
}
export async function whatsappStatus(orgId) {
  const { data } = await supabase.from("integrations").select("status, settings").eq("org_id", orgId).eq("provider", "whatsapp").maybeSingle();
  return { connected: !!(data && data.status === "connected"), template: !!(data && data.settings && data.settings.template_name) };
}
/** Permits added since the page loaded (online applications) — appended to D.assets.permits and marked as
 *  loaded, so they show at once and a later save treats them like any other row. Returns how many were new. */
export async function mergeNewPermits(orgId, D) {
  const { data, error } = await supabase.from("permits").select("*").eq("org_id", orgId).order("submitted_at", { ascending: true });
  if (error) throw error;
  const have = new Set((D.assets.permits || []).map((r) => r._id));
  let added = 0;
  for (const r of data || []) {
    if (have.has(r.id)) continue;
    const arr = permitMeta(permitArr(r), r);
    arr._id = r.id;
    Object.defineProperty(arr, "_orig", { value: JSON.stringify(arr), writable: true, configurable: true, enumerable: false });
    if (D._seen) D._seen.add(r.id);
    D.assets.permits.push(arr);
    added++;
  }
  return added;
}
export async function listPermitTypes(orgId) {
  const { data, error } = await supabase.from("permit_types").select("*").eq("org_id", orgId).order("sort");
  if (error) throw error;
  return data || [];
}
export async function savePermitType(orgId, t) {
  const body = { name: t.name, kind: t.kind, prefix: t.prefix, description: nn(t.description), item_label: t.item_label, qty_label: t.qty_label,
    fee: num(t.fee), fee_per_unit: Math.max(0, num(t.fee_per_unit)), unit_name: nn(String(t.unit_name || "").trim()), validity_days: Math.max(1, Math.round(num(t.validity_days)) || 1), requires_inspection: !!t.requires_inspection,
    online: !!t.online, active: !!t.active, conditions: nn(t.conditions), sort: Math.round(num(t.sort)) || 0, updated_at: new Date().toISOString() };
  const q = t.id ? supabase.from("permit_types").update(body).eq("id", t.id) : supabase.from("permit_types").insert({ ...body, org_id: orgId });
  const { error } = await q;
  if (error) throw error;
}
export async function deletePermitType(id) {
  const { error } = await supabase.from("permit_types").delete().eq("id", id);
  if (error) throw error;
}
export async function listPermitEvents(permitId) {
  const { data, error } = await supabase.from("permit_events").select("*").eq("permit_id", permitId).order("at", { ascending: false }).limit(200);
  if (error) throw error;
  return data || [];
}
export async function addPermitEvent(orgId, permitId, ev) {
  const { data: { user } } = await supabase.auth.getUser();
  const by = (user && (user.user_metadata?.full_name || user.email)) || null;
  const { error } = await supabase.from("permit_events").insert({ org_id: orgId, permit_id: permitId, kind: ev.kind, title: ev.title,
    detail: nn(ev.detail), quantity: nn(ev.quantity), by_name: by });
  if (error) throw error;
}

export async function markPermitEmailed(permitId) {
  const { error } = await supabase.from("permits").update({ email_sent_at: new Date().toISOString() }).eq("id", permitId);
  if (error) throw error;
}

/* ------------------------------------------------------ birthday wishes --- */
export async function addBirthdayWish(orgId, beneficiaryId, year) {
  const { data, error } = await supabase.from("bene_wishes")
    .upsert({ org_id: orgId, beneficiary_id: beneficiaryId, wish_year: year, channel: "whatsapp" }, { onConflict: "beneficiary_id,wish_year" })
    .select("id, beneficiary_id, wish_year, created_at").single();
  if (error) throw error;
  return { id: data.id, beneficiary_id: data.beneficiary_id, year: data.wish_year, at: data.created_at };
}
export async function removeBirthdayWish(id) {
  const { error } = await supabase.from("bene_wishes").delete().eq("id", id);
  if (error) throw error;
}

/* --------------------------------------------------------- communication --- */
/* Loaded on demand when the Communication tab opens (not part of loadOrg): the
   message history, delivery log counts, inbound replies and the WhatsApp Business
   connection. Secrets never come to the browser — the access token lives in a locked
   table that only the Edge Functions can read. */
async function callFn(name, payload) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("your session expired — sign in again");
  const res = await fetch(`${FUNCTIONS_URL}/${name}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = String(out.error || "");
    if (/integrations_whatsapp_phone_uidx|duplicate key/i.test(m)) throw new Error("That WhatsApp number is already connected to another CPA.");
    throw Object.assign(new Error(out.message || m || `request failed (${res.status})`), { code: m });
  }
  return out;
}

export async function loadComm(orgId) {
  const [msgs, stats, inbound, integ] = await Promise.all([
    supabase.from("comm_messages").select("id, title, body, kind, channel, audience, recipient_count, status, created_at").eq("org_id", orgId).order("created_at", { ascending: false }).limit(200),
    supabase.rpc("comm_stats", { p_org: orgId }),
    supabase.from("comm_inbound").select("id, wa_message_id, from_phone, profile_name, msg_type, body, received_at, status").eq("org_id", orgId).order("received_at", { ascending: false }).limit(200),
    supabase.from("integrations").select("id, status, account_label, settings, connected_at, last_used_at").eq("org_id", orgId).eq("provider", "whatsapp").maybeSingle(),
  ]);
  for (const r of [msgs, inbound]) if (r.error) throw r.error;
  const counts = {};
  (stats.data || []).forEach((s) => { (counts[s.message_id] ||= {})[s.status] = Number(s.n); });
  return { msgs: msgs.data || [], counts, inbound: inbound.data || [], wa: integ.data || null };
}

export async function createCommMessage(orgId, { title, body, kind, channel, audience, recipientCount }) {
  const { data, error } = await supabase.from("comm_messages")
    .insert({ org_id: orgId, title, body, kind: kind || "announcement", channel, audience: audience || {}, recipient_count: recipientCount || 0 })
    .select("id, title, body, kind, channel, audience, recipient_count, status, created_at").single();
  if (error) throw error;
  return data;
}
export async function updateCommMessage(id, patch) {
  const { error } = await supabase.from("comm_messages").update(patch).eq("id", id);
  if (error) throw error;
}
export async function listCommLog(messageId) {
  const { data, error } = await supabase.from("comm_log")
    .select("id, beneficiary_id, recipient_name, phone, channel, status, error, status_at").eq("message_id", messageId).order("recipient_name").limit(5000);
  if (error) throw error;
  return data || [];
}
/* manual WhatsApp (wa.me) — one row per member the user opened a chat for */
export async function logCommOpened(orgId, messageId, r) {
  const { error } = await supabase.from("comm_log").insert({
    org_id: orgId, message_id: messageId, beneficiary_id: r.beneficiary_id || null, recipient_name: r.name || "", phone: r.phone || "",
    channel: "whatsapp", status: "opened", status_at: new Date().toISOString(),
  });
  if (error) throw error;
}
export async function deleteCommLogRows(ids) {
  if (!ids.length) return;
  const { error } = await supabase.from("comm_log").delete().in("id", ids);
  if (error) throw error;
}
export async function markCommInbound(id, status) {
  const { error } = await supabase.from("comm_inbound").update({ status }).eq("id", id);
  if (error) throw error;
}
/* ------------------------------------------------- member portal (portal.html) --- */
export async function loadMemberPortal(orgId) {
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const [n, st, sess, logins, push] = await Promise.all([
    supabase.from("member_notices").select("id, title, body, category, pinned, published, event_date, expires_on, created_at").eq("org_id", orgId).order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(200),
    supabase.from("member_portal_settings").select("enabled, whatsapp_bot, office_phone, office_hours, office_address, welcome").eq("org_id", orgId).maybeSingle(),
    supabase.from("member_portal_sessions").select("beneficiary_id, via, kind, created_at").eq("org_id", orgId).gte("created_at", since).limit(5000),
    supabase.from("status_lookups").select("found, source").eq("org_id", orgId).gte("at", since).limit(5000),
    supabase.from("member_push_subs").select("beneficiary_id").eq("org_id", orgId).limit(20000),
  ]);
  if (n.error) throw n.error;
  const s = (sess.data || []).filter((x) => x.kind === "session");
  const l = logins.data || [];
  return {
    notices: n.data || [],
    settings: st.data || { enabled: true, whatsapp_bot: true, office_phone: "", office_hours: "", office_address: "", welcome: "" },
    stats: {
      members: new Set(s.map((x) => x.beneficiary_id)).size, signIns: s.length, viaWhatsApp: s.filter((x) => x.via === "whatsapp").length,
      waLinks: (sess.data || []).filter((x) => x.kind === "login_key").length,
      failed: l.filter((x) => x.source === "portal" && !x.found).length, statusChecks: l.filter((x) => x.source !== "portal").length,
      pushPhones: (push.data || []).length, pushMembers: new Set((push.data || []).map((x) => x.beneficiary_id)).size,
    },
  };
}
export async function saveMemberNotice(orgId, n) {
  const row = { title: n.title, body: n.body || "", category: n.category || "General", pinned: !!n.pinned, published: n.published !== false, event_date: n.event_date || null, expires_on: n.expires_on || null };
  const q = n.id ? supabase.from("member_notices").update(row).eq("id", n.id) : supabase.from("member_notices").insert({ ...row, org_id: orgId });
  const { data, error } = await q.select("id, title, body, category, pinned, published, event_date, expires_on, created_at").single();
  if (error) throw error;
  return data;
}
export async function deleteMemberNotice(id) {
  const { error } = await supabase.from("member_notices").delete().eq("id", id);
  if (error) throw error;
}
export async function saveMemberPortalSettings(orgId, patch) {
  const { error } = await supabase.from("member_portal_settings").upsert({ org_id: orgId, ...patch }, { onConflict: "org_id" });
  if (error) throw error;
}
/* ------------------------------------------------- customisable dashboard layouts --- */
/* → { own: layout|null, def: layout|null } — the person's own layout and the CPA's default (RLS returns only those two). */
export async function getDashLayouts(orgId, view = "exec") {
  const { data: { session } } = await supabase.auth.getSession();
  const me = session && session.user && session.user.id;
  const { data, error } = await supabase.from("dashboard_layouts").select("user_id, layout").eq("org_id", orgId).eq("view", view);
  if (error) throw error;
  const rows = data || [];
  return { own: (rows.find((r) => r.user_id && r.user_id === me) || {}).layout || null, def: (rows.find((r) => !r.user_id) || {}).layout || null };
}
/** Saves (or, with layout = null, removes) the person's own layout — or, with asDefault, the CPA default (admins). */
export async function saveDashLayout(orgId, layout, { view = "exec", asDefault = false } = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const uid = asDefault ? null : session && session.user && session.user.id;
  if (!asDefault && !uid) throw new Error("your session expired — sign in again");
  let q = supabase.from("dashboard_layouts").select("id").eq("org_id", orgId).eq("view", view);
  q = uid ? q.eq("user_id", uid) : q.is("user_id", null);
  const { data: ex, error: e1 } = await q.maybeSingle();
  if (e1) throw e1;
  if (layout == null) { if (ex) { const { error } = await supabase.from("dashboard_layouts").delete().eq("id", ex.id); if (error) throw error; } return; }
  const body = { layout, updated_at: new Date().toISOString() };
  const { error } = ex ? await supabase.from("dashboard_layouts").update(body).eq("id", ex.id)
    : await supabase.from("dashboard_layouts").insert({ org_id: orgId, user_id: uid, view, ...body });
  if (error) throw error;
}

/* ------------------------------------------------------------ death notices --- */
/* One notice per member, ever (unique beneficiary_id): returns the new notice, or null when one
   already existed (e.g. the member was marked Deceased before, then reverted and re-marked). */
export async function addDeathNotice(orgId, beneficiaryId, name) {
  const { data, error } = await supabase.from("death_notices")
    .upsert({ org_id: orgId, beneficiary_id: beneficiaryId, member_name: name || "Member" }, { onConflict: "beneficiary_id", ignoreDuplicates: true })
    .select("id, beneficiary_id, member_name, created_at");
  if (error) throw error;
  const n = (data || [])[0];
  return n ? { id: n.id, beneficiary_id: n.beneficiary_id, name: n.member_name, at: n.created_at } : null;
}
export async function resolveDeathNotice(id, status, messageId) {
  const { error } = await supabase.from("death_notices")
    .update({ status, handled_at: new Date().toISOString(), ...(messageId ? { message_id: messageId } : {}) }).eq("id", id);
  if (error) throw error;
}

/* ---------------------------------------------- remote card signing (sign-request) --- */
export const signRequest = (payload) => callFn("sign-request", payload);
/* beneficiary self-service status checks (member-status Edge Function logs each one) — last 7 days */
export async function statusLookupStats(orgId) {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data, error } = await supabase.from("status_lookups").select("found").eq("org_id", orgId).gte("at", since).limit(5000);
  if (error) throw error;
  return { total: (data || []).length, found: (data || []).filter((x) => x.found).length };
}
export async function listSignatureRequests(beneficiaryId) {
  const { data, error } = await supabase.from("signature_requests")
    .select("id, status, expires_at, created_at, signed_at, needs_id_check")
    .eq("beneficiary_id", beneficiaryId).order("created_at", { ascending: false }).limit(6);
  if (error) throw error;
  return data || [];
}
export async function whatsappConnected(orgId) {
  const { data } = await supabase.from("integrations").select("status").eq("org_id", orgId).eq("provider", "whatsapp").maybeSingle();
  return !!data && data.status === "connected";
}
export const scanFamilyTree = (payload) => callFn("scan-family-tree", payload);
export const whatsappSend = (payload) => callFn("whatsapp-send", payload);
export const whatsappConnect = (payload) => callFn("whatsapp-connect", payload);

/* ---------------------------------------------------------- stage gating --- */
export async function flagStageReview(orgId, toStage, detail) {
  const { error } = await supabase.rpc("flag_stage_review", { p_org: orgId, p_to_stage: toStage, p_detail: detail || {} });
  if (error) throw error;
}

export async function listStageReviews(status = "pending") {
  const { data, error } = await supabase.rpc("list_stage_reviews", { p_status: status });
  if (error) throw error;
  return data || [];
}

export async function decideStageReview(reviewId, decision, note) {
  const { error } = await supabase.rpc("decide_stage_review", { p_review_id: reviewId, p_decision: decision, p_note: note || null });
  if (error) throw error;
}

export async function deleteDoc(doc) {
  const { error } = await supabase.from("documents").delete().eq("id", doc.id);
  if (error) throw error;
  await supabase.storage.from(BUCKET).remove([doc.path]).catch(() => {});
}

/* ---------------------------------------------------------------- save ---- */
/* Reconcile a whole collection: update tagged rows, insert new ones (writing
   the id back onto the array so the next save updates), delete what's gone. */
/* One save per table at a time. Each edit commits straight away, so two saves used to overlap:
   both inserted the same new member, the later one deleted the first copy as "not in my list",
   and the next save deleted the survivor — the member vanished on reload. */
const SAVING = new Map();
function reconcile(table, orgId, rows, toDb) {
  const seen = SAVE_SEEN || new Set();   // data that wasn't loaded from the database: delete nothing
  const run = (SAVING.get(table) || Promise.resolve()).catch(() => {}).then(() => reconcileNow(table, orgId, rows, toDb, seen));
  SAVING.set(table, run);
  return run;
}

async function reconcileNow(table, orgId, rows, toDb, seen) {
  const { data: existing, error: exErr } = await pageAll((a, b) =>
    supabase.from(table).select("id").eq("org_id", orgId).order("id", { ascending: true }).range(a, b));
  if (exErr) throw exErr;
  const keep = new Set();
  const stamp = (row) => Object.defineProperty(row, "_orig", { value: JSON.stringify(row), writable: true, configurable: true, enumerable: false });
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row._id) {
      keep.add(row._id);
      // Unchanged since it was loaded/last saved → nothing to send. Without this, editing one
      // member re-sent an UPDATE for every row in the register, one at a time (~25 min for 1,608).
      if (row._orig !== undefined && row._orig === JSON.stringify(row)) continue;
      const { data: upd, error } = await supabase.from(table).update(toDb(row, i)).eq("id", row._id).select("id");
      if (error) throw error;
      if ((upd && upd.length) || !Object.getOwnPropertyDescriptor(row, "_id").writable) { stamp(row); continue; }
      // the row is gone from the database (removed elsewhere) — save it again rather than lose it
      keep.delete(row._id);
    }
    const { data, error } = await supabase.from(table).insert({ ...toDb(row, i), org_id: orgId }).select("id").single();
    if (error) throw error;
    row._id = data.id;
    seen.add(data.id);
    keep.add(data.id);
    stamp(row);
  }
  const gone = (existing || []).map((r) => r.id).filter((id) => seen.has(id) && !keep.has(id));
  if (gone.length) {
    const { error } = await supabase.from(table).delete().in("id", gone);
    if (error) throw error;
  }
}

async function updateSingleton(table, orgId, body) {
  const { error } = await supabase.from(table).upsert({ ...body, org_id: orgId }, { onConflict: "org_id" });
  if (error) throw error;
}

export async function saveSection(orgId, section, D) {
  SAVE_SEEN = (D && D._seen) || null;   // every reconcile() below is called before the first await
  switch (section) {
    case "cpa": {
      const { error } = await supabase.from("orgs").update({
        name: D.cpa.name, registration: nn(D.cpa.reg), region: nn(D.cpa.region),
        established: D.cpa.established ? Number(D.cpa.established) : null,
        land_extent_ha: num(D.cpa.landExtent), portions: num(D.cpa.portions),
        members_count: num(D.cpa.members),
      }).eq("id", orgId);
      if (error) throw error;
      return;
    }

    case "score": {
      // criteria first (a domain's achieved may be derived from them)
      if (Array.isArray(D.score.criteria)) {
        for (const c of D.score.criteria) {
          if (!c._id) continue;
          const { error } = await supabase.from("score_criteria")
            .update({ achieved: num(c.achieved), weight: num(c.weight), name: c.name, note: nn(c.note), locked: !!c.locked })
            .eq("id", c._id);
          if (error) throw error;
        }
      }
      for (const d of D.score.domains) {
        let achieved = num(d.achieved);
        if (d.detailed && Array.isArray(D.score.criteria)) {
          achieved = Math.round(D.score.criteria
            .filter((c) => c.domain === d.name)
            .reduce((s, c) => s + num(c.achieved), 0));
          d.achieved = achieved;
        }
        const { error } = await supabase.from("score_domains")
          .update({ achieved, detailed: !!d.detailed }).eq("org_id", orgId).eq("name", d.name);
        if (error) throw error;
      }
      return;
    }

    case "committee":
      return reconcile("committee", orgId, D.committee, (r, i) => ({ role: r[0], name: r[1], term: nn(r[2]), body: r[3] || "EXCO", sort: i }));

    case "gov_committees":
      return reconcile("gov_committees", orgId, D.governance.committees, (r, i) => ({
        name: r[0], mandate: nn(r[1]), chair: nn(r[2]), members_count: num(r[3]), cadence: nn(r[4]), status: r[5], sort: i,
      }));
    case "gov_resolutions":
      return reconcile("gov_resolutions", orgId, D.governance.resolutions, (r, i) => ({
        ref: nn(r[0]), res_date: nn(r[1]), meeting: nn(r[2]), decision: r[3], responsible: nn(r[4]), due_date: nn(r[5]), status: r[6], sort: i,
      }));
    case "gov_meetings":
      return reconcile("gov_meetings", orgId, D.governance.meetings, (r, i) => ({
        kind: r[0], meeting_date: nn(r[1]), venue: nn(r[2]), quorum: nn(r[3]), attendance: num(r[4]), minutes_status: r[5], notes: nn(r[6]), sort: i,
      }));
    case "gov_coi":
      return reconcile("gov_coi", orgId, D.governance.coi, (r, i) => ({
        member: r[0], position: nn(r[1]), interest: nn(r[2]), nature: nn(r[3]), declared_on: nn(r[4]), status: r[5], sort: i,
      }));
    case "gov_calendar":
      return reconcile("gov_calendar", orgId, D.governance.calendar, (r, i) => ({
        item: r[0], category: r[1], due_date: nn(r[2]), recurrence: nn(r[3]), responsible: nn(r[4]), status: r[5], sort: i,
      }));
    case "gov_reports":
      return reconcile("gov_reports", orgId, D.governance.reports, (r, i) => ({
        report_type: r[0] || "custom", title: r[1], category: r[2] || "Statutory", period: nn(r[3]), due_date: nn(r[4]),
        status: r[5] || "Not Started", submitted_on: nn(r[6]), submitted_via: nn(r[7]), reference_no: nn(r[8]), dept_email: nn(r[9]),
        meeting_platform: nn(r[10]), meeting_at: nn(r[11]), meeting_url: nn(r[12]), activity: Array.isArray(r[13]) ? r[13] : [],
        notes: nn(r[14]), sort: i,
      }));
    case "gov_contacts":
      return reconcile("gov_contacts", orgId, D.governance.contacts, (r, i) => ({
        name: r[0], office: nn(r[1]), email: nn(r[2]), phone: nn(r[3]), notes: nn(r[4]), sort: i,
      }));

    case "admin_correspondence":
      return reconcile("admin_correspondence", orgId, D.admin.correspondence, (r, i) => ({
        ref: nn(r[0]), direction: r[1], corr_date: nn(r[2]), party: nn(r[3]), subject: r[4], channel: nn(r[5]),
        response_due: nn(r[6]), owner: nn(r[7]), status: r[8], sort: i,
      }));
    case "admin_doa":
      return reconcile("admin_doa", orgId, D.admin.doa, (r, i) => ({
        fn: r[0], category: nn(r[1]), threshold_text: nn(r[2]), approver: nn(r[3]), secondary_approver: nn(r[4]), board_ref: nn(r[5]), sort: i,
      }));
    case "admin_policies":
      return reconcile("admin_policies", orgId, D.admin.policies, (r, i) => ({
        title: r[0], category: nn(r[1]), version: nn(r[2]), adopted_on: nn(r[3]), review_due: nn(r[4]), owner: nn(r[5]), status: r[6], sort: i,
      }));
    case "admin_records":
      return reconcile("admin_records", orgId, D.admin.records, (r, i) => ({
        series: r[0], description: nn(r[1]), medium: r[2], location: nn(r[3]), custodian: nn(r[4]), retention: nn(r[5]), status: r[6], sort: i,
      }));
    case "hr_staff":
      return reconcile("hr_staff", orgId, D.hr.staff, (r, i) => ({
        ref: nn(r[0]), full_name: r[1], position: nn(r[2]), employment_type: r[3], start_date: nn(r[4]),
        reports_to: nn(r[5]), salary_band: nn(r[6]), status: r[7], sort: i,
      }));
    case "hr_positions":
      return reconcile("hr_positions", orgId, D.hr.positions, (r, i) => ({
        title: r[0], department: nn(r[1]), reports_to: nn(r[2]), incumbent: nn(r[3]), headcount: num(r[4]), status: r[5], sort: i,
      }));
    case "hr_payroll":
      return reconcile("hr_payroll", orgId, D.hr.payroll, (r, i) => ({
        period: r[0], headcount: num(r[1]), gross: num(r[2]), deductions: num(r[3]), net: num(r[4]),
        paye_ref: nn(r[5]), uif_ref: nn(r[6]), status: r[7], sort: i,
      }));

    case "actions":
      return reconcile("actions", orgId, D.actions, (r) => ({
        ref: nn(r[0]), category: nn(r[1]), description: r[2], owner: nn(r[3]),
        due_date: nn(r[4]), status: r[5],
      }));

    case "masterfile":
      return reconcile("masterfile_sections", orgId, D.masterFile, (r, i) => ({
        section_no: nn(r[0]), name: r[1], doc_count_label: nn(r[2]),
        completeness_pct: Math.max(0, Math.min(100, num(r[3]))), sort: i,
      }));

    case "beneficiaries":
      return reconcile("beneficiaries", orgId, D.beneficiaryCentre.register, (r, i) => ({
        ref: nn(r[0]), full_name: r[1], gender: nn(r[2]), dob: nn(r[3]), id_masked: nn(r[4]),
        household_ref: nn(r[5]), contact: nn(r[6]), joined_on: nn(r[7]), status: r[8], verification: r[9], notes: nn(r[10]),
        household_role: nn(r[11]), verified_on: nn(r[12]), wish_optout: r[13] === true, parent_ref: nn(r[14]),
        marital_status: nn(r[15]), address: nn(r[16]), sort: i,
      }));
    case "households":
      return reconcile("households", orgId, D.beneficiaryCentre.households, (r, i) => ({
        ref: nn(r[0]), family_representative: nn(r[1]), odi_name: nn(r[2]), odi_id: nn(r[3]),
        descendant1_name: nn(r[4]), descendant1_id: nn(r[5]), descendant2_name: nn(r[6]), descendant2_id: nn(r[7]),
        descendant3_name: nn(r[8]), descendant3_id: nn(r[9]), descendant4_name: nn(r[10]), descendant4_id: nn(r[11]),
        status: r[12], resident: r[13] !== false,
        head_id_number: nn(r[14]), head_phone: nn(r[15]), head_address: nn(r[16]),
        verification_status: r[17] || "Pending", date_registered: nn(r[18]), last_reviewed_date: nn(r[19]),
        land_site_ref: nn(r[20]), benefit_basis: nn(r[21]), dispute_flag: !!r[22], dispute_ref: nn(r[23]),
        descendant5_name: nn(r[24]), descendant5_id: nn(r[25]), descendant6_name: nn(r[26]), descendant6_id: nn(r[27]),
        descendant7_name: nn(r[28]), descendant7_id: nn(r[29]),
        sort: i,
      }));
    case "succession_cases":
      return reconcile("succession_cases", orgId, D.beneficiaryCentre.succession, (r, i) => ({
        deceased_ref: nn(r[0]), deceased_name: r[1], date_of_death: nn(r[2]), successor_name: nn(r[3]),
        relationship: nn(r[4]), lodged_on: nn(r[5]), status: r[6], notes: nn(r[7]), sort: i,
      }));
    case "tenders":
      return reconcile("tenders", orgId, D.tenders.list, (t, i) => ({
        tender_no: nn(t.no), title: t.title, scope: nn(t.scope), category: t.category || "Goods", commodity: nn(t.commodity),
        budget_category: nn(t.budgetCat), est_value: t.estValue === "" || t.estValue == null ? null : num(t.estValue), method: nn(t.method),
        pref_system: t.prefSystem || "80/20", func_threshold: num(t.funcThreshold), briefing: t.briefing || "None",
        briefing_at: nn(t.briefingAt), briefing_venue: nn(t.briefingVenue), advertised_on: nn(t.advertisedOn), advert_media: nn(t.advertMedia),
        closing_at: nn(t.closingAt), closing_venue: nn(t.closingVenue), validity_days: Math.round(num(t.validityDays)) || 90, stage: t.stage || "T01",
        bsc_ref: nn(t.bscRef), bsc_date: nn(t.bscDate), bec_date: nn(t.becDate), bac_ref: nn(t.bacRef), bac_date: nn(t.bacDate),
        award_bid_id: nn(t.awardBidId), award_value: t.awardValue === "" || t.awardValue == null ? null : num(t.awardValue), award_date: nn(t.awardDate),
        objection_ends: nn(t.objectionEnds), po_ref: nn(t.poRef), contract_ref: nn(t.contractRef), contract_start: nn(t.contractStart), contract_end: nn(t.contractEnd),
        delivery: nn(t.delivery), enquiries: nn(t.enquiries),
        requirements: t.requirements || [], func_criteria: t.funcCriteria || [], goals: t.goals || [], activity: t.activity || [], notes: nn(t.notes), sort: i,
      }));
    case "tender_bids":
      return reconcile("tender_bids", orgId, D.tenders.bids, (b, i) => ({
        tender_id: b.tenderId, bidder: b.bidder, csd_no: nn(b.csd), tax_pin: nn(b.taxPin), tax_status: b.taxStatus || "Not checked",
        bbbee_level: nn(b.bbbee), cipc_no: nn(b.cipc), contact: nn(b.contact), price: b.price === "" || b.price == null ? null : num(b.price),
        received_at: nn(b.receivedAt), late: !!b.late, docs: b.docs || {}, admin_ok: b.adminOk == null ? null : !!b.adminOk,
        func_scores: b.funcScores || {}, goal_points: b.goalPoints || {}, outcome: b.outcome || "Received", notes: nn(b.notes), sort: i,
      }));
    case "beneficiary_applications":
      return reconcile("beneficiary_applications", orgId, D.beneficiaryCentre.applications, (r, i) => ({
        ref: nn(r[0]), family_name: r[1], applicant_name: nn(r[2]), applicant_id: nn(r[3]), contact: nn(r[4]), address: nn(r[5]),
        claimed_odi: nn(r[6]), household_ref: nn(r[7]), relationship: nn(r[8]),
        members_count: r[9] === "" || r[9] == null ? null : Math.round(num(r[9])), lodged_on: nn(r[10]),
        evidence: Array.isArray(r[11]) ? r[11] : [], status: r[12] || "Received",
        decision_on: nn(r[13]), decision_ref: nn(r[14]), notes: nn(r[15]), people: Array.isArray(r[16]) ? r[16] : [], sort: i,
      }));
    case "beneficiary_disputes":
      return reconcile("beneficiary_disputes", orgId, D.beneficiaryCentre.disputes, (r, i) => ({
        ref: nn(r[0]), dtype: r[1], parties: nn(r[2]), description: nn(r[3]), raised_on: nn(r[4]), status: r[5], resolution: nn(r[6]), sort: i,
      }));

    case "beneficiary":
      return updateSingleton("beneficiary_figures", orgId, {
        total: num(D.beneficiary.total), verified: num(D.beneficiary.verified),
        pending: num(D.beneficiary.pending), disputed: num(D.beneficiary.disputed),
        female: num(D.beneficiary.female), male: num(D.beneficiary.male),
        households: num(D.beneficiary.households), succession: num(D.beneficiary.succession),
      });

    case "land":
      return reconcile("land_portions", orgId, D.assets.land, (r, i) => ({
        portion: r[0], primary_use: nn(r[1]), extent_ha: num(r[2]), lease: nn(r[3]), status: r[4], sort: i,
      }));
    case "leases":
      return reconcile("land_leases", orgId, D.assets.leases, (r, i) => ({
        party: r[0], portion: nn(r[1]), land_use: nn(r[2]), area_ha: num(r[3]),
        start_date: nn(r[4]), end_date: nn(r[5]), rental: num(r[6]), status: r[7], sort: i,
      }));
    case "allocations":
      return reconcile("land_allocations", orgId, D.assets.allocations, (r, i) => ({
        beneficiary: r[0], portion: nn(r[1]), purpose: nn(r[2]), area_ha: num(r[3]),
        allocated_on: nn(r[4]), agreement_ref: nn(r[5]), status: r[6], sort: i,
      }));
    case "movable":
      return reconcile("movable_assets", orgId, D.assets.movable, (r, i) => ({
        asset_class: r[0], item_count: Math.round(num(r[1])), condition: nn(r[2]),
        category: nn(r[3]), asset_no: nn(r[4]), make: nn(r[5]), model: nn(r[6]), serial_no: nn(r[7]),
        location: nn(r[8]), custodian: nn(r[9]), purchase_date: nn(r[10]), cost: r[11] === "" || r[11] == null ? null : num(r[11]),
        supplier: nn(r[12]), warranty_until: nn(r[13]), status: nn(r[14]), notes: nn(r[15]), sort: i,
      }));
    case "permits":
      return reconcile("permits", orgId, D.assets.permits, (r, i) => ({
        name: r[0], valid_until: nn(r[1]), status: r[2] || "Not Started",
        commodity: r[3] || "Other", applicant_name: nn(r[4]), applicant_email: nn(r[5]), site_ref: nn(r[6]),
        species: nn(r[7]), quantity: nn(r[8]), purpose: nn(r[9]), workflow_stage: r[10] || "Not Started",
        permit_number: nn(r[11]), decision_notes: nn(r[12]),
        direction: r[14] || "Issued", permit_type: nn(r[15]), application_ref: nn(r[16]), submitted_via: nn(r[17]), submitted_at: nn(r[18]),
        applicant_type: nn(r[19]), applicant_phone: nn(r[20]), applicant_id_masked: nn(r[21]), company_name: nn(r[22]), member_ref: nn(r[23]),
        valid_from: nn(r[24]), valid_to: nn(r[25]), fee_amount: r[26] === "" || r[26] == null ? null : num(r[26]), fee_status: nn(r[27]),
        receipt_no: nn(r[28]), paid_on: nn(r[29]), conditions: nn(r[30]), issued_on: nn(r[31]), decided_on: nn(r[32]), decided_by: nn(r[33]),
        inspection_date: nn(r[34]), inspection_notes: nn(r[35]), inspector: nn(r[36]), renewal_of: nn(r[37]), location_detail: nn(r[38]),
        method_statement: nn(r[39]), transport: nn(r[40]), buyer: nn(r[41]), issuing_authority: nn(r[42]), responsible: nn(r[43]),
        sort: i,
      }));
    case "infrastructure":
      return reconcile("infrastructure", orgId, D.assets.infrastructure, (r, i) => ({
        name: r[0], itype: r[1], location: nn(r[2]), install_year: num(r[3]) || null, value: num(r[4]),
        condition: r[5], status: r[6], notes: nn(r[7]), sort: i,
      }));
    case "asset_maintenance":
      return reconcile("asset_maintenance", orgId, D.assets.maintenance, (r, i) => ({
        asset: r[0], asset_kind: r[1], task: r[2], scheduled_date: nn(r[3]), completed_date: nn(r[4]),
        cost: num(r[5]), responsible: nn(r[6]), status: r[7], notes: nn(r[8]), sort: i,
      }));
    case "prod_enterprises":
      return reconcile("prod_enterprises", orgId, D.productivity.enterprises, (r, i) => ({
        etype: r[0], name: r[1], portion: nn(r[2]), area_ha: num(r[3]), units: nn(r[4]), manager: nn(r[5]), status: r[6], notes: nn(r[7]), sort: i,
      }));
    case "prod_water":
      return reconcile("prod_water", orgId, D.productivity.water, (r, i) => ({
        name: r[0], source: r[1], allocation_m3: num(r[2]), usage_m3: num(r[3]), licence_ref: nn(r[4]), status: r[5], notes: nn(r[6]), sort: i,
      }));
    case "prod_records":
      return reconcile("prod_records", orgId, D.productivity.records, (r, i) => ({
        rtype: r[0], enterprise: nn(r[1]), period: nn(r[2]), description: r[3], quantity: num(r[4]), unit: nn(r[5]), amount: num(r[6]), sort: i,
      }));

    case "finance":
      return updateSingleton("finance_figures", orgId, {
        annual_budget: num(D.finance.annualBudget), ytd_income_budget: num(D.finance.ytdIncomeBudget),
        ytd_income_actual: num(D.finance.ytdIncomeActual), ytd_exp_budget: num(D.finance.ytdExpBudget),
        ytd_exp_actual: num(D.finance.ytdExpActual), cash_balance: num(D.finance.cashBalance),
        cash_months: D.finance.cashMonths || [], cash_trend: (D.finance.cashTrend || []).map(Number),
      });
    case "categories":
      return reconcile("budget_categories", orgId, D.finance.categories, (r, i) => ({
        name: r[0], budget: num(r[1]), actual: num(r[2]), sort: i,
      }));

    case "fin_transactions":
      return reconcile("fin_transactions", orgId, D.finProc.transactions, (r, i) => ({
        txn_date: nn(r[0]), description: r[1], category: nn(r[2]), ttype: r[3], amount: num(r[4]),
        method: nn(r[5]), reference: nn(r[6]), reconciled: !!r[7], sort: i,
      }));
    case "proc_suppliers":
      return reconcile("proc_suppliers", orgId, D.finProc.suppliers, (r, i) => ({
        name: r[0], category: nn(r[1]), contact: nn(r[2]), reg_no: nn(r[3]), tax_clearance: r[4], bee_level: nn(r[5]), status: r[6], sort: i,
      }));
    case "proc_requisitions":
      return reconcile("proc_requisitions", orgId, D.finProc.requisitions, (r, i) => ({
        ref: nn(r[0]), req_date: nn(r[1]), description: r[2], category: nn(r[3]), amount: num(r[4]),
        requested_by: nn(r[5]), approved_by: nn(r[6]), status: r[7], sort: i,
      }));
    case "proc_purchase_orders":
      return reconcile("proc_purchase_orders", orgId, D.finProc.pos, (r, i) => ({
        ref: nn(r[0]), po_date: nn(r[1]), supplier: nn(r[2]), description: r[3], amount: num(r[4]), requisition_ref: nn(r[5]), status: r[6], sort: i,
      }));
    case "fin_payments":
      return reconcile("fin_payments", orgId, D.finProc.payments, (r, i) => ({
        pay_date: nn(r[0]), payee: r[1], description: nn(r[2]), amount: num(r[3]), method: nn(r[4]), po_ref: nn(r[5]), reference: nn(r[6]), status: r[7], sort: i,
      }));

    case "fin_bills":
      return reconcile("fin_bills", orgId, D.finProc.bills, (r, i) => ({
        ref: nn(r[0]), bill_type: r[1] || "Other", provider: nn(r[2]), account_number: nn(r[3]),
        bill_date: nn(r[4]), due_date: nn(r[5]), amount: num(r[6]), amount_paid: num(r[7]),
        status: r[8] || "Outstanding", notes: nn(r[9]), sort: i,
      }));

    case "fin_quotes":
      return reconcile("fin_quotes", orgId, D.finProc.quotes, (r, i) => ({
        requisition_ref: nn(r[0]), description: r[1], supplier: nn(r[2]), amount: num(r[3]),
        quote_date: nn(r[4]), selected: !!r[5], notes: nn(r[6]), sort: i,
      }));

    case "fin_contracts":
      return reconcile("fin_contracts", orgId, D.finProc.contracts, (r, i) => ({
        ref: nn(r[0]), party: r[1], purpose: nn(r[2]), contract_type: nn(r[3]),
        start_date: nn(r[4]), end_date: nn(r[5]), value: num(r[6]), renewal: nn(r[7]),
        status: r[8] || "Active", notes: nn(r[9]), sort: i,
      }));

    case "fin_grn":
      return reconcile("fin_grn", orgId, D.finProc.grn, (r, i) => ({
        ref: nn(r[0]), po_ref: nn(r[1]), description: r[2], received_date: nn(r[3]), received_by: nn(r[4]),
        condition: r[5] || "Good", discrepancy: nn(r[6]), status: r[7] || "Received", notes: nn(r[8]), sort: i,
      }));

    case "fin_afs":
      return reconcile("fin_afs", orgId, D.finProc.afs, (r, i) => ({
        financial_year: r[0], status: r[1] || "Draft", auditor: nn(r[2]), date_approved_members: nn(r[3]),
        date_filed_dalrrd: nn(r[4]), date_filed_cipc: nn(r[5]), notes: nn(r[6]), sort: i,
      }));

    case "fin_member_pay":
      return reconcile("fin_member_pay", orgId, D.finProc.memberPay, (r, i) => ({
        member_name: r[0], role: nn(r[1]), payment_type: r[2] || "Sitting Allowance", amount: num(r[3]),
        period: nn(r[4]), resolution_ref: nn(r[5]), disclosed_agm: !!r[6], notes: nn(r[7]), sort: i,
      }));

    case "fin_bank_recon":
      return reconcile("fin_bank_recon", orgId, D.finProc.bankRecon, (r, i) => ({
        period: r[0], bank_balance: num(r[1]), book_balance: num(r[2]), prepared_by: nn(r[3]),
        reviewed_by: nn(r[4]), status: r[5] || "Draft", notes: nn(r[6]), sort: i,
      }));

    case "fin_close":
      return reconcile("fin_close", orgId, D.finProc.close, (r, i) => ({
        period: r[0], journals_posted: !!r[1], accruals_done: !!r[2], bank_rec_done: !!r[3], reports_issued: !!r[4],
        signed_off_by: nn(r[5]), sign_off_date: nn(r[6]), notes: nn(r[7]), sort: i,
      }));

    case "projects":
      return reconcile("projects", orgId, D.projects, (r, i) => ({
        name: r[0], stage: nn(r[1]), budget: num(r[2]), spent: num(r[3]),
        progress_pct: Math.max(0, Math.min(100, num(r[4]))), status: r[5],
        business_case: r[6] || "None", funder: nn(r[7]), cofunding: num(r[8]),
        readiness: Math.max(0, Math.min(100, num(r[9]))), impact: r[10] || "Medium", sort: i,
      }));

    case "markets":
      return reconcile("markets", orgId, D.commercial.markets, (r, i) => ({
        commodity: r[0], buyer: nn(r[1]), channel: nn(r[2]), volume: nn(r[3]), price_basis: nn(r[4]),
        agreement: r[5], status: r[6], notes: nn(r[7]), sort: i,
      }));
    case "partnerships":
      return reconcile("partnerships", orgId, D.commercial.partnerships, (r, i) => ({
        partner: r[0], ptype: r[1], purpose: nn(r[2]), start_date: nn(r[3]), end_date: nn(r[4]), status: r[5], notes: nn(r[6]), sort: i,
      }));
    case "revenue_streams":
      return reconcile("revenue_streams", orgId, D.commercial.revenue, (r, i) => ({
        stream: r[0], source: r[1], annual_amount: num(r[2]), recurring: !!r[3], status: r[4], notes: nn(r[5]), sort: i,
      }));

    case "impact":
      return updateSingleton("impact_figures", orgId, {
        jobs_this_year: num(D.impact.jobsThisYear), jobs_cumulative: num(D.impact.jobsCumulative),
        hectares_active: num(D.impact.hectaresActive), hectares_total: num(D.impact.hectaresTotal),
        households_benefit: num(D.impact.householdsBenefit), households_total: num(D.impact.householdsTotal),
        revenue: num(D.impact.revenue), training: num(D.impact.training),
        jobs_by_year: D.impact.jobsByYear || [],
      });

    default:
      throw new Error("unknown section: " + section);
  }
}

/* ------------------------------------------------------------ realtime ---- */
/* One schema-wide subscription; RLS already limits events to the viewer's
   orgs, and we filter to the active org client-side. Debounced. */
export function subscribe(orgId, onChange) {
  let timer = null;
  const bump = () => { clearTimeout(timer); timer = setTimeout(onChange, 250); };
  const ch = supabase
    .channel(`cpa360:${orgId}`)
    .on("postgres_changes", { event: "*", schema: "public" }, (payload) => {
      const nw = payload.new || {}, od = payload.old || {};
      const known = "org_id" in nw || "org_id" in od || "id" in nw || "id" in od;
      const mine = nw.org_id === orgId || od.org_id === orgId || nw.id === orgId || od.id === orgId;
      // RLS already limits events to the viewer's orgs; refresh if it's this one
      // (or if the event is too sparse to tell — better a wasted reload than a miss).
      if (mine || !known) bump();
    })
    .subscribe();
  return ch;
}

export function unsubscribe(ch) {
  if (ch) supabase.removeChannel(ch);
}
/* ------------------------------------------------- whole-CPA reports (cpa-report.js) --- */
const CPA_REPORT_COLS = "id, style, audience, title, period_from, period_to, sections, narrative, status, issued_at, issued_by, created_at, updated_at";
export async function listCpaReports(orgId) {
  const { data, error } = await supabase.from("cpa_reports").select(CPA_REPORT_COLS).eq("org_id", orgId).order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return data || [];
}
export async function saveCpaReport(orgId, r) {
  const row = { style: r.style, audience: r.audience, title: r.title, period_from: r.period_from, period_to: r.period_to,
    sections: r.sections || [], narrative: r.narrative || {} };
  const q = r.id ? supabase.from("cpa_reports").update(row).eq("id", r.id).eq("status", "Draft") : supabase.from("cpa_reports").insert({ ...row, org_id: orgId });
  const { data, error } = await q.select(CPA_REPORT_COLS).single();
  if (error) throw error;
  return data;
}
export async function issueCpaReport(id, html, by) {
  const { data, error } = await supabase.from("cpa_reports").update({ status: "Issued", issued_html: html, issued_at: new Date().toISOString(), issued_by: by || null })
    .eq("id", id).select(CPA_REPORT_COLS).single();
  if (error) throw error;
  return data;
}
export async function getCpaReportHtml(id) {
  const { data, error } = await supabase.from("cpa_reports").select("issued_html").eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? data.issued_html : "";
}
export async function deleteCpaReport(id) {
  const { error } = await supabase.from("cpa_reports").delete().eq("id", id).eq("status", "Draft");
  if (error) throw error;
}

/* ------------------------------------------------- land compartments (timber-map.js) --- */
export async function listCompartments(orgId) {
  const { data, error } = await supabase.from("land_compartments").select("id, name, portion, kind, species").eq("org_id", orgId).order("sort");
  if (error) throw error;
  return data || [];
}
export async function setPermitCompartment(permitId, compartmentId) {
  const { error } = await supabase.from("permits").update({ compartment_id: compartmentId || null }).eq("id", permitId);
  if (error) throw error;
}
