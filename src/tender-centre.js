/* CPA360 — Tender Centre screens. The rules (codes, thresholds, gates, scoring, documents) are in tender-logic.js;
   this file draws them and saves through the dashboard's commit(). Tenders and bids are records on
   DATA.tenders.list / DATA.tenders.bids (see repo.js). */
import {
  STAGES, CANCELLED, METHODS, CATEGORIES, BRIEFINGS, TAX_STATUSES, BID_OUTCOMES, PREF_SYSTEMS, RETURNABLES, TEMPLATES, OBJECTION_DAYS,
  stageName, stageIndex, nextStage, methodFor, methodByCode, prefSystemFor, evaluate, stageGate, newTender, defaultGoals, addDays,
  tenderNoticeHtml, openingRegisterHtml, evaluationReportHtml, awardLetterHtml,
  purchaseOrderHtml, contractHtml, financeEntries, defaultRefs, CONTRACT_FORMS,
} from "./tender-logic.js";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "register", label: "Tender Register" },
  { id: "awards", label: "Awards & Contracts" },
  { id: "codes", label: "Codes & Rules" },
];
const OPEN_STAGES = ["T01", "T02", "T03", "T04", "T05", "T06", "T07", "T08"];
const BBBEE_LEVELS = ["", "Level 1", "Level 2", "Level 3", "Level 4", "Level 5", "Level 6", "Level 7", "Level 8", "Non-compliant", "Not submitted"];
const state = { open: null };     // the tender whose workspace is showing (by row id; survives a reload)

/* datetime-local ⇄ stored ISO */
const pad = (n) => String(n).padStart(2, "0");
const toLocal = (iso) => { if (!iso) return ""; const d = new Date(iso); return isNaN(d) ? "" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocal = (v) => (v ? new Date(v).toISOString() : "");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const when = (iso) => (iso ? new Date(iso).toLocaleString("en-ZA", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const num = (v) => (v === "" || v == null || isNaN(+v) ? "" : +v);

export function renderTenderCentre(strip, body, ctx) {
  const { h } = ctx, { esc } = h;
  const D = ctx.data();
  D.tenders ||= { list: [], bids: [] };
  const T = D.tenders;
  const bidsOf = (t) => T.bids.filter((b) => b.tenderId === t._id);
  const log = (t, what) => { t.activity = [...(t.activity || []), { at: new Date().toISOString(), what }]; };
  const winnerOf = (t) => T.bids.find((b) => b._id === t.awardBidId);
  const pendingFinance = (t) => { const w = winnerOf(t); if (!w || !D.finProc) return null; const e = financeEntries(t, w, D.finProc); return e.po || e.contract || e.supplier ? e : null; };
  /* The award goes into Finance's registers: supplier (if new), purchase order, contract — never twice. */
  async function sendToFinance(t) {
    const e = pendingFinance(t);
    if (!e) return 0;
    const fin = D.finProc, done = [];
    if (e.supplier) { fin.suppliers.push(e.supplier); done.push("supplier"); }
    if (e.po) { fin.pos.push(e.po); done.push(`PO ${e.po[0]}`); }
    if (e.contract) { fin.contracts.push(e.contract); done.push(`contract ${e.contract[0]}`); }
    log(t, `Added to Finance & Procurement: ${done.join(", ")}`);
    if (e.supplier) await ctx.commit("proc_suppliers");
    if (e.po) await ctx.commit("proc_purchase_orders");
    if (e.contract) await ctx.commit("fin_contracts");
    return done.length;
  }
  const save = async (withBids) => { await ctx.commit("tenders"); if (withBids) await ctx.commit("tender_bids"); };
  const stagePill = (code) => (code === CANCELLED ? h.pill("Cancelled", "critical")
    : h.pill(`${esc(code)} · ${esc(stageName(code))}`, code === "T11" ? "good" : ["T04", "T05", "T06", "T07", "T08"].includes(code) ? "warning" : "neutral"));

  strip.innerHTML = h.subtabStrip("tenders", TABS);
  h.wireSubtabs(strip);
  const cur = ctx.subtab() || "overview";
  if (cur === "register" && state.open) {
    const t = T.list.find((x) => String(x._id) === state.open);
    if (t) return workspace(t);
    state.open = null;
  }
  ({ overview, register, awards, codes }[cur] || overview)();

  /* ------------------------------------------------------------ overview -- */
  function overview() {
    const open = T.list.filter((t) => OPEN_STAGES.includes(t.stage));
    const year = String(new Date().getFullYear());
    const awarded = T.list.filter((t) => t.awardDate && String(t.awardDate).startsWith(year) && t.stage !== CANCELLED);
    const soon = open.filter((t) => t.stage === "T04" && t.closingAt && new Date(t.closingAt) > new Date() && new Date(t.closingAt) - new Date() < 7 * 864e5);
    const counts = STAGES.map((s) => ({ s, n: T.list.filter((t) => t.stage === s.code).length }));
    const acts = T.list.flatMap((t) => (t.activity || []).map((a) => ({ ...a, t }))).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8);
    body.innerHTML = `
      <div class="grid grid-4">
        ${h.statTile("Open tenders", open.length, "From need to award", open.length ? "warning" : "")}
        ${h.statTile("Advertised now", T.list.filter((t) => t.stage === "T04").length, soon.length ? `${soon.length} closing within 7 days` : "Open for bids", soon.length ? "warning" : "")}
        ${h.statTile("Value in the pipeline", h.fmtR(open.reduce((s, t) => s + (+t.estValue || 0), 0)), "Estimated, incl. VAT", "")}
        ${h.statTile(`Awarded in ${year}`, h.fmtR(awarded.reduce((s, t) => s + (+t.awardValue || 0), 0)), `${awarded.length} award${awarded.length === 1 ? "" : "s"}`, "good")}
      </div>
      <div class="card" style="margin-top:18px;">
        <div class="card-head"><div><h3>Pipeline by stage</h3><span class="hint">Every tender moves through these steps in order — the next step unlocks once the current one is complete.</span></div>
          ${ctx.canEdit ? `<button class="btn primary" type="button" data-tc-new>+ New tender</button>` : ""}</div>
        <div class="table-wrap"><table><thead><tr><th>Code</th><th>Stage</th><th>Who</th><th class="num">Tenders</th></tr></thead><tbody>
        ${counts.map(({ s, n }) => `<tr><td class="mono">${s.code}</td><td style="font-weight:600;">${esc(s.name)}</td><td style="color:var(--ink-muted);">${esc(s.who)}</td><td class="num mono">${n || ""}</td></tr>`).join("")}
        </tbody></table></div>
      </div>
      ${soon.length ? `<div class="card" style="margin-top:18px;"><div class="card-head"><h3>Closing within 7 days</h3></div>
        ${soon.map((t) => `<div class="le-row"><span><span class="mono">${esc(t.no)}</span> — ${esc(t.title)}</span><span class="mono">${esc(when(t.closingAt))}</span></div>`).join("")}</div>` : ""}
      <div class="card" style="margin-top:18px;"><div class="card-head"><h3>Recent activity</h3></div>
        ${acts.length ? acts.map((a) => `<div class="le-row"><span><span class="mono">${esc(a.t.no)}</span> — ${esc(a.what)}</span><span class="hint">${esc(when(a.at))}</span></div>`).join("")
          : `<p class="muted">No tender activity yet. Start with “New tender” — there is a ready-made template for pecan nut trees.</p>`}
      </div>`;
    const nb = body.querySelector("[data-tc-new]");
    if (nb) nb.onclick = createTender;
  }

  /* ------------------------------------------------------------ register -- */
  function register() {
    h.mountRegister(body, {
      title: "Tender Register", hint: "Every tender and quotation, with its number, method, stage and bids. Open one to run it through the process.",
      columns: [{ label: "Tender no." }, { label: "Description" }, { label: "Method" }, { label: "Estimated value", cls: "num" }, { label: "Closing" }, { label: "Stage" }, { label: "Bids", cls: "num" }, { label: "Docs" }, { label: "" }],
      rows: () => T.list,
      empty: "No tenders yet — use “New tender”.",
      cell: (t) => [`<span class="mono">${esc(t.no)}</span>`, `<span style="font-weight:600;">${esc(t.title)}</span>${t.commodity ? `<div class="hint">${esc(t.commodity)}</div>` : ""}`,
        `<span class="mono" title="${esc((methodByCode(t.method) || {}).name || "")}">${esc(t.method)}</span>`, `<span class="mono">${t.estValue === "" ? "" : h.fmtR(t.estValue)}</span>`,
        `<span class="mono">${esc(when(t.closingAt))}</span>`, stagePill(t.stage), `<span class="mono">${bidsOf(t).length || ""}</span>`,
        t._id ? h.docChip("tender", t._id, "Tender pack — specification, advert, briefing minutes") : "",
        `<button type="button" class="btn small" data-tc-open="${esc(t._id || "")}"${t._id ? "" : " disabled"}>Open</button>`],
      addNew: null, extraTools: [`<button class="btn primary" data-tc-new type="button">+ New tender</button>`],
      // no bulk select/delete: a tender is only removed as an unused draft, from its own workspace
      manage: () => h.toast("Open a tender to change it — every change is logged on its file."), section: "tenders",
      search: "Search number, description, commodity…", rowId: (t) => t._id,
      rerender: () => ctx.rerender(),
    });
    h.wireDocChips(body, T.list, (t) => `Tender pack — ${t.no}`);
    body.querySelectorAll("[data-tc-open]").forEach((b) => (b.onclick = () => { state.open = b.dataset.tcOpen; ctx.rerender(); }));
    const nb = body.querySelector("[data-tc-new]");
    if (nb) nb.onclick = createTender;
  }

  function createTender() {
    h.openModal("New tender", [
      { key: "tpl", label: "Start from", type: "select", options: ["Blank tender", ...TEMPLATES.map((x) => x.label)], value: "Blank tender" },
      { key: "title", label: "Description (leave blank to use the template's)", type: "text", value: "" },
      { key: "value", label: "Estimated value incl. VAT (R) — sets the procurement method and preference system", type: "number", value: "" },
      { key: "info", label: "How the value decides the method", type: "info", value: METHODS.map((m) => `${m.code}: ${m.name}${isFinite(m.max) ? ` (up to ${h.fmtR(m.max)})` : ` (above ${h.fmtR(1000000)})`}`).join(" · ") },
    ], (o) => {
      const tpl = TEMPLATES.find((x) => x.label === o.tpl);
      const t = newTender({ cpaName: D.cpa.name, template: tpl ? tpl.id : null, estValue: num(o.value), existingNos: T.list.map((x) => x.no) });
      if (o.title) t.title = o.title;
      if (!t.title) { h.toast("Give the tender a description.", true); return false; }
      log(t, `Created (${t.method}, ${t.prefSystem})${tpl ? ` from the “${tpl.label}” template` : ""}`);
      T.list.push(t);
      h.toast(`Tender ${t.no} created.`);
      save().then(() => { if (t._id) { state.open = String(t._id); ctx.setSubtab("register"); ctx.rerender(); } });
    }, "Create");
  }

  /* ----------------------------------------------------------- workspace -- */
  function workspace(t) {
    const bids = bidsOf(t), ev = evaluate(t, bids), m = methodByCode(t.method) || methodFor(t.estValue);
    const nxt = t.stage === CANCELLED ? null : nextStage(t.stage), gate = nxt ? stageGate(t, bids) : [];
    const si = stageIndex(t.stage), sys = PREF_SYSTEMS[t.prefSystem] || PREF_SYSTEMS["80/20"];
    const row = (k, v) => `<dt>${esc(k)}</dt><dd>${v || `<span class="muted">—</span>`}</dd>`;
    const winner = T.bids.find((b) => b._id === t.awardBidId);
    const evRow = (b) => ev.rows.find((r) => r.bid === b);
    const ed = ctx.canEdit && t.stage !== CANCELLED && t.stage !== "T11";
    body.innerHTML = `
      <div style="margin:6px 0 12px;"><button type="button" class="btn small" data-tc-back>← All tenders</button></div>
      <div class="card">
        <div class="card-head"><div><div class="mono" style="color:var(--ink-muted);">${esc(t.no)}</div><h3 style="font-size:17px;">${esc(t.title)}</h3>
          <span class="hint">${esc(t.category)} · ${esc(m.code)} — ${esc(m.name)} · ${esc(t.prefSystem)} preference system</span></div>
          <span style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;align-items:center;">${stagePill(t.stage)} ${t._id ? h.docChip("tender", t._id, "Tender pack") : ""}</span></div>
        <div class="tc-track" style="display:flex;gap:3px;flex-wrap:wrap;margin:6px 0 4px;">${STAGES.map((s, i) => `<span title="${esc(s.code)} · ${esc(s.name)} — ${esc(s.what)}"
          style="flex:1 1 60px;min-width:60px;padding:5px 6px;border-radius:6px;font-size:11px;line-height:1.25;border:1px solid var(--border);
          ${t.stage === CANCELLED ? "opacity:.55;" : i < si ? "background:var(--status-good);color:#fff;border-color:transparent;" : i === si ? "background:var(--navy,#1f3a5f);color:#fff;border-color:transparent;" : ""}">
          <b class="mono">${s.code}</b><br>${esc(s.name)}</span>`).join("")}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px;">
          ${ed ? `<button class="btn" type="button" data-tc-edit="details">Edit details</button><button class="btn" type="button" data-tc-edit="setup">Documents &amp; scoring</button>
                 <button class="btn" type="button" data-tc-edit="advert">Advert &amp; closing</button><button class="btn" type="button" data-tc-edit="committees">Committees &amp; award</button>` : ""}
          <button class="btn" type="button" data-tc-doc="notice">Tender notice</button>
          ${si >= 4 ? `<button class="btn" type="button" data-tc-doc="opening">Bid opening register</button>` : ""}
          ${si >= 5 && bids.length ? `<button class="btn" type="button" data-tc-doc="evaluation">Evaluation report</button>` : ""}
          ${winner && si >= 7 ? `<button class="btn" type="button" data-tc-doc="award">Letter of award</button>
            <button class="btn" type="button" data-tc-doc="po">Purchase order</button>
            <button class="btn" type="button" data-tc-doc="contract">Contract (${esc((CONTRACT_FORMS[t.category] || CONTRACT_FORMS.Goods).code)})</button>` : ""}
          ${ctx.canEdit && winner && si >= 8 && pendingFinance(t) ? `<button class="btn primary" type="button" data-tc-finance title="Adds the purchase order, contract and supplier to Finance & Procurement">Send to Finance</button>` : ""}
          ${ed && t.stage !== CANCELLED ? `<button class="btn danger" type="button" data-tc-cancel>Cancel tender</button>` : ""}
          ${ctx.canEdit && ["T01", "T02"].includes(t.stage) && !bids.length ? `<button class="btn danger" type="button" data-tc-delete>Delete draft</button>` : ""}
        </div>
      </div>

      ${nxt ? `<div class="card" style="margin-top:14px;border-left:4px solid ${gate.length ? "var(--status-warning)" : "var(--status-good)"};">
        <div class="card-head"><div><h3>Next step: ${esc(nxt)} · ${esc(stageName(nxt))}</h3>
          <span class="hint">${esc((STAGES.find((s) => s.code === t.stage) || {}).what || "")}</span></div>
          ${ctx.canEdit ? `<button class="btn primary" type="button" data-tc-advance ${gate.length ? "disabled" : ""}>Move to ${esc(nxt)}</button>` : ""}</div>
        ${gate.length ? `<ul style="margin:4px 0 0 18px;">${gate.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : `<p style="margin:0;">Everything needed is in place.</p>`}
      </div>` : ""}

      <div class="split" style="margin-top:14px;">
        <div class="card"><div class="card-head"><h3>Details</h3></div><dl class="kv">
          ${row("Commodity", esc(t.commodity))}${row("Budget line", esc(t.budgetCat))}${row("Estimated value", t.estValue === "" ? "" : h.fmtR(t.estValue))}
          ${row("Procurement method", `<span class="mono">${esc(m.code)}</span> ${esc(m.name)}`)}
          ${row("Preference system", `${esc(t.prefSystem)} — ${sys.price} price / ${sys.pref} specific goals`)}
          ${row("Functionality threshold", +t.funcThreshold > 0 ? `${esc(t.funcThreshold)}%` : "Not used")}
          ${row("Advertised", t.advertisedOn ? `${esc(h.fmtDay(t.advertisedOn))}${t.advertMedia ? ` — ${esc(t.advertMedia)}` : ""}` : "")}
          ${row("Briefing session", t.briefing === "None" ? "None" : `${esc(t.briefing)} — ${esc(when(t.briefingAt))}`)}
          ${row("Closing", esc(when(t.closingAt)))}
          ${row("Bid validity", `${esc(t.validityDays)} days`)}
          ${row("BSC approval", t.bscRef ? `${esc(t.bscRef)} · ${esc(h.fmtDay(t.bscDate))}` : "")}
          ${row("BEC report", t.becDate ? esc(h.fmtDay(t.becDate)) : "")}
          ${row("BAC resolution", t.bacRef ? `${esc(t.bacRef)} · ${esc(h.fmtDay(t.bacDate))}` : "")}
          ${row("Awarded to", winner ? `<b>${esc(winner.bidder)}</b> — ${h.fmtR(t.awardValue)} on ${esc(h.fmtDay(t.awardDate))}` : "")}
          ${row("Objection period ends", t.objectionEnds ? esc(h.fmtDay(t.objectionEnds)) : t.awardDate ? esc(h.fmtDay(addDays(t.awardDate, OBJECTION_DAYS))) : "")}
          ${row("Purchase order", t.poRef ? `<span class="mono">${esc(t.poRef)}</span>` : "")}
          ${row("Contract", t.contractRef ? `<span class="mono">${esc(t.contractRef)}</span>${t.contractStart ? ` · ${esc(h.fmtDay(t.contractStart))}` : ""}${t.contractEnd ? ` to ${esc(h.fmtDay(t.contractEnd))}` : ""}` : "")}
        </dl></div>
        <div class="card"><div class="card-head"><h3>Specification</h3></div>
          <div style="white-space:pre-wrap;font-size:13px;">${esc(t.scope) || `<span class="muted">Not written yet.</span>`}</div>
          ${t.delivery ? `<div class="hint" style="margin-top:10px;"><b>Delivery:</b> ${esc(t.delivery)}</div>` : ""}
        </div>
      </div>

      <div class="split" style="margin-top:14px;">
        <div class="card"><div class="card-head"><h3>Returnable documents</h3></div>
          ${(t.requirements || []).map((r) => `<div class="le-row"><span><span class="mono" style="color:var(--ink-muted);">${esc(r.code)}</span> ${esc(r.label)}</span>${r.mandatory ? h.pill("Mandatory", "warning") : h.pill("Optional", "neutral")}</div>`).join("") || `<p class="muted">None listed.</p>`}
        </div>
        <div class="card"><div class="card-head"><h3>Evaluation criteria</h3></div>
          ${+t.funcThreshold > 0 ? `<div class="hint" style="margin-bottom:4px;">Functionality — threshold ${esc(t.funcThreshold)}%</div>${(t.funcCriteria || []).map((c) => `<div class="le-row"><span>${esc(c.name)}</span><span class="mono">${esc(c.weight)}</span></div>`).join("")}` : `<div class="hint">No functionality stage.</div>`}
          <div class="hint" style="margin:10px 0 4px;">Preference — specific goals (${sys.pref} points)</div>
          ${(t.goals || []).map((g) => `<div class="le-row"><span>${esc(g.name)}</span><span class="mono">${esc(g.points)}</span></div>`).join("") || `<p class="muted">None — price only.</p>`}
        </div>
      </div>

      <div class="card" style="margin-top:14px;">
        <div class="card-head"><div><h3>Bids received (${bids.length})</h3><span class="hint">Scores update as you record compliance, functionality ratings and verified preference points.${ev.minPrice ? ` Lowest acceptable price: ${h.fmtR(ev.minPrice)}.` : ""}</span></div>
          ${ed && si >= 4 ? `<button class="btn primary" type="button" data-tc-bid="">+ Record bid</button>` : ""}</div>
        <div class="table-wrap"><table><thead><tr><th>Bidder</th><th>CSD no.</th><th class="num">Bid price</th><th>Compliance</th>${+t.funcThreshold > 0 ? `<th class="num">Functionality</th>` : ""}
          <th class="num">Price pts</th><th class="num">Pref. pts</th><th class="num">Total</th><th class="num">Rank</th><th>Outcome</th><th>Docs</th><th></th></tr></thead><tbody>
        ${bids.map((b) => { const r = evRow(b) || {}; return `<tr${b._id === t.awardBidId ? ` style="background:rgba(12,163,12,.08);"` : ""}>
          <td style="font-weight:600;">${esc(b.bidder)}${b.late ? ` ${h.pill("Late", "critical")}` : ""}</td><td class="mono">${esc(b.csd)}</td><td class="num mono">${b.price === "" ? "" : h.fmtR(b.price)}</td>
          <td>${r.responsive ? h.pill("Responsive", "good") : b.adminOk == null && !r.reasons?.length ? h.pill("Not assessed", "neutral") : `<span title="${esc((r.reasons || []).join("; "))}">${h.pill("Non-responsive", "critical")}</span>`}</td>
          ${+t.funcThreshold > 0 ? `<td class="num mono">${r.func == null ? "" : `${r.func}%`}${r.responsive && !r.passedFunc ? " ✗" : ""}</td>` : ""}
          <td class="num mono">${r.rank ? r.pricePts.toFixed(2) : ""}</td><td class="num mono">${r.rank ? r.prefPts.toFixed(2) : ""}</td>
          <td class="num mono" style="font-weight:700;">${r.rank ? r.total.toFixed(2) : ""}</td><td class="num mono">${r.rank || ""}</td>
          <td>${h.statusPill(b.outcome)}</td><td>${b._id ? h.docChip("tender-bid", b._id, "Bid submission") : ""}</td>
          <td>${ed ? `<button type="button" class="btn small" data-tc-bid="${esc(b._id || "")}">Edit</button>` : ""}</td></tr>`; }).join("")
          || `<tr><td colspan="12" class="muted">${si >= 4 ? "No bids recorded yet." : "Bids are recorded once the tender is advertised (T04)."}</td></tr>`}
        </tbody></table></div>
        ${ev.rows.some((r) => r.reasons.length) ? `<div class="hint" style="margin-top:8px;">${ev.rows.filter((r) => r.reasons.length).map((r) => `<b>${esc(r.bid.bidder)}:</b> ${esc(r.reasons.join("; "))}`).join("<br>")}</div>` : ""}
      </div>

      <div class="card" style="margin-top:14px;"><div class="card-head"><h3>Activity</h3></div>
        ${[...(t.activity || [])].reverse().map((a) => `<div class="le-row"><span>${esc(a.what)}</span><span class="hint">${esc(when(a.at))}</span></div>`).join("") || `<p class="muted">Nothing yet.</p>`}
        ${t.notes ? `<div class="hint" style="margin-top:8px;white-space:pre-wrap;"><b>Notes:</b> ${esc(t.notes)}</div>` : ""}
      </div>`;

    body.querySelector("[data-tc-back]").onclick = () => { state.open = null; ctx.rerender(); };
    body.querySelectorAll("[data-tc-edit]").forEach((b) => (b.onclick = () => editTender(t, b.dataset.tcEdit)));
    body.querySelectorAll("[data-tc-bid]").forEach((b) => (b.onclick = () => editBid(t, b.dataset.tcBid ? T.bids.find((x) => String(x._id) === b.dataset.tcBid) : null)));
    body.querySelectorAll("[data-tc-doc]").forEach((b) => (b.onclick = () => printDoc(t, b.dataset.tcDoc)));
    h.wireDocChips(body, [t, ...bids], (r) => (r === t ? `Tender pack — ${t.no}` : `Bid submission — ${r.bidder}`));
    const adv = body.querySelector("[data-tc-advance]");
    if (adv) adv.onclick = () => advance(t);
    const fb = body.querySelector("[data-tc-finance]");
    if (fb) fb.onclick = async () => { const n = await sendToFinance(t); await save(); ctx.rerender(); h.toast(n ? "Added to Finance & Procurement — see Purchase Orders and Contracts." : "Already in Finance & Procurement."); };
    const cn = body.querySelector("[data-tc-cancel]");
    if (cn) cn.onclick = () => h.openModal(`Cancel ${t.no}`, [
      { key: "why", label: "Reason (recorded on the file — e.g. no responsive bids, budget no longer available, need fell away)", type: "textarea", value: "", required: true },
    ], (o) => { t.stage = CANCELLED; log(t, `Cancelled — ${o.why}`); ctx.rerender(); save(); h.toast(`${t.no} cancelled.`); }, "Cancel tender");
    const del = body.querySelector("[data-tc-delete]");
    if (del) del.onclick = () => h.confirmModal(`Delete the draft ${t.no}? Tender numbers are not reused.`, () => {
      T.list.splice(T.list.indexOf(t), 1); state.open = null; ctx.rerender(); save(); h.toast("Draft deleted.");
    });
  }

  /* moving to the next stage — the gate has already been checked */
  function advance(t) {
    const bids = bidsOf(t), to = nextStage(t.stage);
    if (!to || stageGate(t, bids).length) return;
    h.confirmModal(`Move ${t.no} to ${to} · ${stageName(to)}?`, () => {
      let withBids = false;
      if (to === "T07") {           // the BEC's results go on each bid
        const ev = evaluate(t, bids);
        ev.rows.forEach((r) => { r.bid.outcome = !r.responsive ? "Non-responsive" : !r.passedFunc ? "Eliminated (functionality)" : r.rank === 1 ? "Recommended" : "Evaluated"; });
        withBids = true;
      }
      if (to === "T08") {           // award: notify, start the objection period, number the PO and contract
        t.objectionEnds = t.objectionEnds || addDays(t.awardDate, OBJECTION_DAYS);
        t.poRef ||= defaultRefs(t).po;
        t.contractRef ||= defaultRefs(t).contract;
        bids.forEach((b) => { if (b._id === t.awardBidId) b.outcome = "Awarded"; else if (["Recommended", "Evaluated"].includes(b.outcome)) b.outcome = "Unsuccessful"; });
        withBids = true;
      }
      log(t, `Moved to ${to} · ${stageName(to)}`);
      t.stage = to;
      ctx.rerender();
      // signing the contract (T09) puts the PO, contract and supplier into Finance & Procurement
      (to === "T09" ? sendToFinance(t) : Promise.resolve(0)).then((n) => save(withBids).then(() => { if (n) ctx.rerender(); }));
      h.toast(`${t.no} is now at ${to} · ${stageName(to)}.${to === "T09" ? " The purchase order and contract are in Finance & Procurement." : ""}`);
    });
  }

  /* --------------------------------------------------------------- edits -- */
  function editTender(t, group) {
    const bids = bidsOf(t), cats = ["", ...((D.finance && D.finance.categories) || []).map((c) => c[0])];
    if (t.budgetCat && !cats.includes(t.budgetCat)) cats.push(t.budgetCat);
    const lines = (arr, k) => (arr || []).map((x) => `${x.name} | ${x[k]}`).join("\n");
    const parse = (s, k) => String(s || "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.lastIndexOf("|"); return i < 0 ? { name: l, [k]: 0 } : { name: l.slice(0, i).trim(), [k]: +l.slice(i + 1).trim() || 0 }; });
    const groups = {
      details: ["Tender details", [
        { key: "no", label: "Tender number", type: "text", value: t.no },
        { key: "title", label: "Description", type: "text", value: t.title, required: true },
        { key: "category", label: "Category", type: "select", options: CATEGORIES, value: t.category },
        { key: "commodity", label: "Commodity (what is being bought)", type: "text", value: t.commodity },
        { key: "budget", label: "Budget line it is paid from", type: "select", options: cats, value: t.budgetCat },
        { key: "value", label: "Estimated value incl. VAT (R)", type: "number", value: t.estValue },
        { key: "method", label: `Procurement method (by value: ${methodFor(t.estValue).code})`, type: "select", options: METHODS.map((x) => `${x.code} — ${x.name}`), value: `${t.method} — ${(methodByCode(t.method) || {}).name || ""}` },
        { key: "pref", label: `Preference system (by value: ${prefSystemFor(t.estValue)})`, type: "select", options: Object.keys(PREF_SYSTEMS), value: t.prefSystem },
        { key: "scope", label: "Specification / terms of reference", type: "textarea", value: t.scope },
        { key: "delivery", label: "Delivery / performance terms", type: "textarea", value: t.delivery },
        { key: "notes", label: "Notes (deviations, reasons, decisions)", type: "textarea", value: t.notes },
      ], (o) => {
        const was = t.method, mByValue = methodFor(num(o.value)).code;
        Object.assign(t, { no: o.no || t.no, title: o.title, category: o.category, commodity: o.commodity, budgetCat: o.budget, estValue: num(o.value),
          method: o.method.split(" — ")[0], prefSystem: o.pref, scope: o.scope, delivery: o.delivery, notes: o.notes });
        if (t.method !== mByValue) log(t, `Method set to ${t.method} although the value indicates ${mByValue} — reasons must be recorded in the notes`);
        else if (was !== t.method) log(t, `Method changed to ${t.method}`);
        if (t.prefSystem === "90/10" && (t.goals || []).reduce((s, g) => s + (+g.points || 0), 0) > 10) t.goals = defaultGoals("90/10");
      }],
      setup: ["Documents & scoring", [
        { key: "docs", label: "Returnable documents required", type: "checks", options: [...RETURNABLES.map((r) => r.label), ...(t.requirements || []).filter((r) => !RETURNABLES.some((x) => x.code === r.code)).map((r) => r.label)], value: (t.requirements || []).map((r) => r.label) },
        { key: "mand", label: "Of these, MANDATORY (a bid without one is disqualified)", type: "checks", options: [...RETURNABLES.map((r) => r.label), ...(t.requirements || []).filter((r) => !RETURNABLES.some((x) => x.code === r.code)).map((r) => r.label)], value: (t.requirements || []).filter((r) => r.mandatory).map((r) => r.label) },
        { key: "other", label: "Other documents — one per line; start the line with * if it is mandatory", type: "textarea", value: "" },
        { key: "thr", label: "Functionality threshold % (0 = no functionality stage; 60–70 is usual)", type: "number", value: t.funcThreshold },
        { key: "crit", label: "Functionality criteria — one per line as: criterion | weight (weights total 100)", type: "textarea", value: lines(t.funcCriteria, "weight") },
        { key: "goals", label: `Specific goals — one per line as: goal | points (total ${(PREF_SYSTEMS[t.prefSystem] || PREF_SYSTEMS["80/20"]).pref} on ${t.prefSystem})`, type: "textarea", value: lines(t.goals, "points") },
      ], (o) => {
        const known = [...RETURNABLES, ...(t.requirements || [])];
        const reqs = o.docs.map((label) => { const k = known.find((r) => r.label === label); return { code: k.code, label, mandatory: o.mand.includes(label) }; });
        String(o.other || "").split("\n").map((l) => l.trim()).filter(Boolean).forEach((l, i) => {
          const mandatory = l.startsWith("*"), label = l.replace(/^\*\s*/, "");
          reqs.push({ code: `X${(t.requirements || []).length + i + 1}`, label, mandatory });
        });
        Object.assign(t, { requirements: reqs, funcThreshold: num(o.thr) || 0, funcCriteria: parse(o.crit, "weight"), goals: parse(o.goals, "points") });
        if (bids.length) log(t, "Documents / scoring changed after bids were received — record why in the notes");
      }],
      advert: ["Advert & closing", [
        { key: "adv", label: "Advertised on", type: "date", value: t.advertisedOn },
        { key: "media", label: "Where it was advertised (newspaper, CPA notice board, CSD, website)", type: "text", value: t.advertMedia },
        { key: "brief", label: "Briefing session", type: "select", options: BRIEFINGS, value: t.briefing },
        { key: "briefAt", label: "Briefing date and time", type: "datetime-local", value: toLocal(t.briefingAt) },
        { key: "briefVenue", label: "Briefing venue", type: "text", value: t.briefingVenue },
        { key: "close", label: `Closing date and time (${(methodByCode(t.method) || {}).minDays || 0} days minimum after advertising)`, type: "datetime-local", value: toLocal(t.closingAt) },
        { key: "closeVenue", label: "Where bids are delivered (tender box address)", type: "text", value: t.closingVenue },
        { key: "valid", label: "Bid validity (days after closing)", type: "number", value: t.validityDays },
        { key: "enq", label: "Enquiries — name, phone, email", type: "textarea", value: t.enquiries },
      ], (o) => Object.assign(t, { advertisedOn: o.adv, advertMedia: o.media, briefing: o.brief, briefingAt: fromLocal(o.briefAt), briefingVenue: o.briefVenue,
        closingAt: fromLocal(o.close), closingVenue: o.closeVenue, validityDays: num(o.valid) || 90, enquiries: o.enq })],
      committees: ["Committees & award", [
        { key: "bscRef", label: "Bid Specification Committee — approval reference", type: "text", value: t.bscRef },
        { key: "bscDate", label: "BSC approval date", type: "date", value: t.bscDate },
        { key: "becDate", label: "Bid Evaluation Committee — report date", type: "date", value: t.becDate },
        { key: "bacRef", label: "Bid Adjudication Committee — resolution number", type: "text", value: t.bacRef },
        { key: "bacDate", label: "BAC resolution date", type: "date", value: t.bacDate },
        { key: "award", label: "Award to (ranked bids only)", type: "select", options: ["", ...evaluate(t, bids).ranked.map((r) => `${r.rank}. ${r.bid.bidder} — ${h.fmtR(r.bid.price)}`)],
          value: (() => { const r = evaluate(t, bids).ranked.find((x) => x.bid._id === t.awardBidId); return r ? `${r.rank}. ${r.bid.bidder} — ${h.fmtR(r.bid.price)}` : ""; })() },
        { key: "awardValue", label: "Award value incl. VAT (R)", type: "number", value: t.awardValue },
        { key: "awardDate", label: `Award date (objection period: ${OBJECTION_DAYS} days)`, type: "date", value: t.awardDate },
        { key: "poref", label: "Purchase order number", type: "text", value: t.poRef || (t.awardBidId ? defaultRefs(t).po : "") },
        { key: "cref", label: "Contract number", type: "text", value: t.contractRef || (t.awardBidId ? defaultRefs(t).contract : "") },
        { key: "cstart", label: "Contract start", type: "date", value: t.contractStart },
        { key: "cend", label: "Contract end", type: "date", value: t.contractEnd },
      ], (o) => {
        const ranked = evaluate(t, bids).ranked, pick = ranked.find((r) => `${r.rank}. ${r.bid.bidder} — ${h.fmtR(r.bid.price)}` === o.award);
        Object.assign(t, { bscRef: o.bscRef, bscDate: o.bscDate, becDate: o.becDate, bacRef: o.bacRef, bacDate: o.bacDate, awardBidId: pick ? pick.bid._id : "",
          awardValue: num(o.awardValue) === "" && pick ? +pick.bid.price : num(o.awardValue), awardDate: o.awardDate,
          objectionEnds: o.awardDate ? addDays(o.awardDate, OBJECTION_DAYS) : "", poRef: o.poref, contractRef: o.cref, contractStart: o.cstart, contractEnd: o.cend });
      }],
    };
    const [title, fields, apply] = groups[group];
    h.openModal(`${title} — ${t.no}`, fields, (o) => { apply(o); log(t, `${title} updated`); ctx.rerender(); save(); });
  }

  function editBid(t, b) {
    if (!t._id) { h.toast("Still saving the tender — try again in a moment.", true); return; }
    const isNew = !b;
    b ||= { tenderId: t._id, bidder: "", csd: "", taxPin: "", taxStatus: "Not checked", bbbee: "", cipc: "", contact: "", price: "", receivedAt: "",
      late: false, docs: {}, adminOk: null, funcScores: {}, goalPoints: {}, outcome: "Received", notes: "" };
    const reqs = t.requirements || [], crit = t.funcCriteria || [], goals = t.goals || [];
    h.openModal(`${isNew ? "Record bid" : "Bid"} — ${t.no}`, [
      { key: "bidder", label: "Bidder (registered name)", type: "text", value: b.bidder, required: true },
      { key: "contact", label: "Contact person, phone and address", type: "textarea", value: b.contact },
      { key: "csd", label: "CSD supplier number (MAAA…)", type: "text", value: b.csd },
      { key: "taxPin", label: "Tax compliance status PIN", type: "text", value: b.taxPin },
      { key: "tax", label: "Tax compliance status (checked on CSD / SARS)", type: "select", options: TAX_STATUSES, value: b.taxStatus },
      { key: "cipc", label: "CIPC registration number", type: "text", value: b.cipc },
      { key: "bbbee", label: "B-BBEE status level", type: "select", options: BBBEE_LEVELS, value: b.bbbee },
      { key: "price", label: "Bid price incl. VAT (R) — as read out at the opening", type: "number", value: b.price },
      { key: "recv", label: "Received (date and time)", type: "datetime-local", value: toLocal(b.receivedAt) },
      { key: "late", label: "Received after the closing time?", type: "select", options: ["No", "Yes — late"], value: b.late ? "Yes — late" : "No" },
      { key: "docs", label: "Phase 1 — documents submitted", type: "checks", options: reqs.map((r) => `${r.code} — ${r.label}${r.mandatory ? " (mandatory)" : ""}`), value: reqs.filter((r) => (b.docs || {})[r.code]).map((r) => `${r.code} — ${r.label}${r.mandatory ? " (mandatory)" : ""}`) },
      { key: "admin", label: "Phase 1 — administrative compliance (BEC finding)", type: "select", options: ["Not assessed", "Compliant", "Non-compliant"], value: b.adminOk == null ? "Not assessed" : b.adminOk ? "Compliant" : "Non-compliant" },
      ...(+t.funcThreshold > 0 ? crit.map((c, i) => ({ key: `f${i}`, label: `Phase 2 — ${c.name} (weight ${c.weight}) — rating 0–5`, type: "number", value: (b.funcScores || {})[c.name] ?? "" })) : []),
      ...goals.map((g, i) => ({ key: `g${i}`, label: `Preference — ${g.name}: verified points (max ${g.points})`, type: "number", value: (b.goalPoints || {})[g.name] ?? "" })),
      { key: "outcome", label: "Outcome", type: "select", options: BID_OUTCOMES, value: b.outcome },
      { key: "notes", label: "Notes", type: "textarea", value: b.notes },
    ], (o) => {
      Object.assign(b, { bidder: o.bidder, contact: o.contact, csd: o.csd, taxPin: o.taxPin, taxStatus: o.tax, cipc: o.cipc, bbbee: o.bbbee, price: num(o.price),
        receivedAt: fromLocal(o.recv), late: o.late !== "No", docs: Object.fromEntries(reqs.filter((r) => o.docs.some((x) => x.startsWith(r.code + " — "))).map((r) => [r.code, true])),
        adminOk: o.admin === "Not assessed" ? null : o.admin === "Compliant", outcome: o.outcome, notes: o.notes,
        funcScores: Object.fromEntries(crit.map((c, i) => [c.name, o[`f${i}`]]).filter(([, v]) => v !== "" && v != null).map(([k, v]) => [k, Math.min(5, Math.max(0, +v))])),
        goalPoints: Object.fromEntries(goals.map((g, i) => [g.name, o[`g${i}`]]).filter(([, v]) => v !== "" && v != null).map(([k, v]) => [k, Math.min(+goals.find((g) => g.name === k).points || 0, Math.max(0, +v))])) });
      if (isNew) { T.bids.push(b); log(t, `Bid recorded: ${b.bidder}${b.price !== "" ? ` — ${h.fmtR(b.price)}` : ""}${b.late ? " (LATE)" : ""}`); }
      ctx.rerender();
      save(true);
    }, isNew ? "Record bid" : "Save");
  }

  function printDoc(t, kind) {
    const bids = bidsOf(t), cpa = { name: D.cpa.name, reg: D.cpa.reg };
    const html = kind === "notice" ? tenderNoticeHtml(t, cpa) : kind === "opening" ? openingRegisterHtml(t, bids, cpa)
      : kind === "evaluation" ? evaluationReportHtml(t, bids, cpa)
      : kind === "po" ? purchaseOrderHtml(t, winnerOf(t), cpa, ctx.signers())
      : kind === "contract" ? contractHtml(t, winnerOf(t), cpa, ctx.signers())
      : awardLetterHtml(t, winnerOf(t), cpa, ctx.signers());
    const w = window.open(URL.createObjectURL(new Blob([html], { type: "text/html" })), "_blank");
    if (!w) h.toast("Allow pop-ups to open the document.", true);
  }

  /* -------------------------------------------------------------- awards -- */
  function awards() {
    const rows = T.list.filter((t) => stageIndex(t.stage) >= 7);
    body.innerHTML = `
      <div class="grid grid-4">
        ${h.statTile("Awards", rows.length, "On record", "")}
        ${h.statTile("Total awarded", h.fmtR(rows.reduce((s, t) => s + (+t.awardValue || 0), 0)), "Incl. VAT", "")}
        ${h.statTile("In objection period", rows.filter((t) => t.stage === "T08").length, "Not yet contracted", "warning")}
        ${h.statTile("Contracts running", rows.filter((t) => ["T09", "T10"].includes(t.stage)).length, "Delivery & payment", "good")}
      </div>
      <div class="table-wrap" style="margin-top:18px;"><table><thead><tr><th>Tender no.</th><th>Description</th><th>Awarded to</th><th class="num">Value</th><th>Award date</th><th>Objections until</th><th>Contract</th><th>Stage</th><th></th></tr></thead><tbody>
      ${rows.map((t) => { const w = T.bids.find((b) => b._id === t.awardBidId); return `<tr><td class="mono">${esc(t.no)}</td><td style="font-weight:600;">${esc(t.title)}</td><td>${esc(w ? w.bidder : "")}</td>
        <td class="num mono">${h.fmtR(t.awardValue)}</td><td class="mono">${esc(h.fmtDay(t.awardDate))}</td><td class="mono">${esc(h.fmtDay(t.objectionEnds))}</td>
        <td class="mono">${esc(t.contractRef)}${t.poRef ? `<div class="hint">PO ${esc(t.poRef)}</div>` : ""}${t.contractEnd ? `<div class="hint">to ${esc(h.fmtDay(t.contractEnd))}</div>` : ""}</td><td>${stagePill(t.stage)}</td>
        <td><button type="button" class="btn small" data-tc-open="${esc(t._id)}">Open</button></td></tr>`; }).join("")
        || `<tr><td colspan="9" class="muted">No awards yet.</td></tr>`}</tbody></table></div>`;
    body.querySelectorAll("[data-tc-open]").forEach((b) => (b.onclick = () => { state.open = b.dataset.tcOpen; ctx.setSubtab("register"); ctx.rerender(); }));
  }

  /* --------------------------------------------------------------- codes -- */
  function codes() {
    const tbl = (head, rows) => `<div class="table-wrap"><table><thead><tr>${head.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i === 0 ? ` class="mono"` : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    body.innerHTML = `
      <div class="illus-banner" role="note">A CPA is not bound by the PFMA, but funders and the Department expect public money to be spent the government way. These rules follow
        National Treasury supply-chain practice and the Preferential Procurement Regulations, 2022. If the CPA's own SCM policy differs, the thresholds can be changed.</div>
      <div class="card" style="margin-top:14px;"><div class="card-head"><h3>Tender numbers</h3></div>
        <p style="margin:0;"><span class="mono">${esc(D.cpa.name ? (newTender({ cpaName: D.cpa.name, estValue: 2e6 }).no) : "MCPA/BID/2026/001")}</span> — CPA prefix / kind (BID open tender, FQ formal quotations, RFQ three quotes, PC petty cash) / year / running number. Numbers are never reused.</p></div>
      <div class="card" style="margin-top:14px;"><div class="card-head"><h3>Stage codes</h3></div>${tbl(["Code", "Stage", "Responsible", "What happens"], [...STAGES.map((s) => [s.code, `<b>${esc(s.name)}</b>`, esc(s.who), esc(s.what)]), ["X", "<b>Cancelled</b>", "Chairperson", "Reason recorded on the file; bidders notified."]])}</div>
      <div class="card" style="margin-top:14px;"><div class="card-head"><h3>Procurement method by value (incl. VAT)</h3></div>${tbl(["Code", "Method", "Value", "Committees", "Minimum"], METHODS.map((m, i) => [m.code, esc(m.name),
        `${i ? `over ${h.fmtR(METHODS[i - 1].max)}` : "up to"}${isFinite(m.max) ? `${i ? " up to " : " "}${h.fmtR(m.max)}` : ""}`, m.committees ? "BSC → BEC → BAC" : "Delegated official", `${m.minQuotes > 1 ? `${m.minQuotes} quotations` : ""}${m.minDays ? `${m.minQuotes > 1 ? "; " : ""}advertised ${m.minDays} days` : ""}` || "—"]))}</div>
      <div class="card" style="margin-top:14px;"><div class="card-head"><h3>Preference point system (PPPFA)</h3></div>
        ${tbl(["System", "Applies to", "Price", "Specific goals"], [["80/20", "Estimated value up to R50 million", "80", "20"], ["90/10", "Estimated value above R50 million", "90", "10"]])}
        <p class="hint" style="margin-top:8px;">Price points: <b>Ps = P × (1 − (Pt − Pmin) ÷ Pmin)</b>, where P is 80 or 90, Pt the bid price and Pmin the lowest acceptable bid. Functionality (if used) is scored first:
        each criterion rated 0–5 and weighted; a bid below the threshold is not considered further. The highest total wins; a tie goes to the higher preference points.
        Award to anyone other than the highest scorer needs objective reasons on the file. Objection period after award: ${OBJECTION_DAYS} days.</p></div>
      <div class="card" style="margin-top:14px;"><div class="card-head"><h3>Standard bidding documents and returnables</h3></div>${tbl(["Code", "Document", "Default"], RETURNABLES.map((r) => [esc(r.code), esc(r.label) + (r.only ? ` <span class="hint">(${esc(r.only.join(", "))})</span>` : ""), r.mandatory ? "Mandatory" : "Optional"]))}</div>`;
  }
}
