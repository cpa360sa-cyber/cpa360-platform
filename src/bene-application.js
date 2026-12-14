/* CPA360 — a New Application (Beneficiaries → New Applications), with every person it covers.
   A family applies to be added to the register as descendants of an ODI. Besides the applicant and the claim, the
   application now holds the whole line of people (beneficiary_applications.people, a JSON list):
     { id, name, idm (masked ID), dob, gender, gen ("ODI" | "1st Descendant"… | "Spouse / other"), parent (another
       person's id, or "reg:<member no.>" for someone already on the register), rel (relationship to the applicant),
       alive, docs (ID / birth certificate received), added (member no. once added to the register) }
   The screen shows them as a family line — ODI › children › grandchildren — with quick "add child" / "add sibling",
   SA-ID auto-fill (birth date, gender), and a check of every person against the register and the other applications
   so duplicates are caught before the committee decides. Approved applications are added to the register in one step
   (dashboard.js → addApplicationPeople), each person linked to the household, their parent and their generation.
   Everything the dashboard owns comes in through `x`. */
import { compareToRow, last4 } from "./family-tree-logic.js";
import { readPdfFields, fromFields, fromAi, toPeople } from "./application-form-read.js";
import { toPicture } from "./id-ocr.js";
import { MEMBER_ROWS, FORM_EVIDENCE } from "./application-form-pdf.js";

export const GENS = ["ODI", "1st Descendant", "2nd Descendant", "3rd Descendant", "4th Descendant", "5th Descendant", "6th Descendant", "7th Descendant", "Spouse / other"];
const genLevel = (g) => (g === "ODI" ? 0 : (/^(\d)/.exec(g || "") || [])[1] ? +/^(\d)/.exec(g)[1] : null);
const genOf = (n) => (n === 0 ? "ODI" : n >= 1 && n <= 7 ? `${n}${["", "st", "nd", "rd"][n] || "th"} Descendant` : "Spouse / other");
const uid = () => "p" + Math.random().toString(36).slice(2, 9);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const maskId = (raw) => { const s = String(raw || "").replace(/\s/g, ""); return s.length <= 4 ? s : "*".repeat(s.length - 4) + s.slice(-4); };
/** SA ID → { dob, gender } when it is a valid 13-digit number */
export function fromSaId(raw) {
  const id = String(raw || "").replace(/\D/g, "");
  if (id.length !== 13) return null;
  let sum = 0;
  for (let i = 0; i < 13; i++) { let d = +id[12 - i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } sum += d; }
  if (sum % 10) return null;
  const yy = +id.slice(0, 2), mm = +id.slice(2, 4), dd = +id.slice(4, 6);
  const nowYY = new Date().getFullYear() % 100, yr = yy > nowYY ? 1900 + yy : 2000 + yy;
  const d = new Date(Date.UTC(yr, mm - 1, dd));
  if (d.getUTCMonth() !== mm - 1 || d.getUTCDate() !== dd) return null;
  return { dob: `${yr}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`, gender: +id.slice(6, 10) >= 5000 ? "Male" : "Female" };
}
/** People in family-line order (each person followed by their children), with their depth in the list. */
export function lineOrder(people) {
  const ids = new Set(people.map((p) => p.id)), kids = new Map();
  people.forEach((p) => { const k = p.parent && ids.has(p.parent) ? p.parent : "__root"; (kids.get(k) || kids.set(k, []).get(k)).push(p); });
  const sortG = (a, b) => (genLevel(a.gen) ?? 99) - (genLevel(b.gen) ?? 99);
  const out = [], seen = new Set();
  const walk = (k, depth) => (kids.get(k) || []).slice().sort(sortG).forEach((p) => { if (seen.has(p.id)) return; seen.add(p.id); out.push({ p, depth }); walk(p.id, depth + 1); });
  walk("__root", 0);
  people.forEach((p) => { if (!seen.has(p.id)) out.push({ p, depth: 0 }); });
  return out;
}
/** Possible duplicates for one person: register rows and people in OTHER applications. */
export function personMatches(p, register, apps, selfApp, hhRef) {
  if (!String(p.name || "").trim()) return [];
  const q = { name: p.name, last4: last4(p.idm), dob: p.dob || "" };
  const out = [];
  for (const r of register) { const c = compareToRow(q, r, hhRef); if (c) out.push({ kind: "register", level: c.level, reason: c.reason, ref: r[0], name: r[1], hh: r[5] }); }
  for (const a of apps) {
    if (a === selfApp) continue;
    for (const o of a[16] || []) {
      const c = compareToRow(q, [o.added || "", o.name, "", o.dob || "", o.idm || "", a[7] || ""], hhRef);
      if (c) out.push({ kind: "application", level: c.level, reason: c.reason, ref: a[0], name: o.name, status: a[12] });
    }
  }
  return out.sort((a, b) => (b.level === "exact") - (a.level === "exact")).slice(0, 3);
}

/* ===================================================================== screen === */
export function openApplication(x, r, opts = {}) {
  const isNew = !!opts.isNew, people = (Array.isArray(r[16]) ? r[16] : []).map((p) => ({ ...p }));
  const reg = () => x.DATA.beneficiaryCentre.register || [];
  const st = { tab: opts.tab || "people" };
  const hhRegMembers = (hh) => reg().filter((m) => hh && m[5] === hh && m[8] !== "Removed");
  const { scrim, close } = x.govModal(isNew ? "New application" : `Application ${r[0] || ""} — ${r[1] || "(no family)"}`, `<div id="ba"></div>`,
    `<button class="btn" data-act="close" type="button">Cancel</button>
     ${!isNew ? `<button class="btn" type="button" id="ba-print">Print summary</button>` : ""}
     <button class="btn" type="button" id="ba-formpdf" title="This application on the official paper form, already filled in — to print, sign and file">Fill in the paper form</button>
     ${!isNew && x.CAN_EDIT && ["Approved", "Added to Register"].includes(r[12]) ? `<button class="btn" type="button" id="ba-add">Add approved people to the register</button>` : ""}
     ${x.CAN_EDIT ? `<button class="btn primary" type="button" id="ba-save">Save application</button>` : ""}`, 1100);
  const box = scrim.querySelector("#ba");
  const f = { ref: r[0], family: r[1], applicant: r[2], idm: r[3], contact: r[4], address: r[5], odi: r[6], hh: r[7], rel: r[8], lodged: r[10], evidence: [...(r[11] || [])], status: r[12] || "Received", decided: r[13], dref: r[14], notes: r[15] };

  const readForm = () => {
    box.querySelectorAll("[data-f]").forEach((el) => {
      const k = el.dataset.f;
      if (k === "hh") f.hh = x.refFromHhLabel(el.value);
      else f[k] = el.value;
    });
    if (box.querySelector("[data-ev]")) f.evidence = [...box.querySelectorAll("[data-ev]:checked")].map((c) => c.value);
  };
  const readPeople = () => {
    box.querySelectorAll("[data-pid]").forEach((row) => {
      const p = people.find((q) => q.id === row.dataset.pid); if (!p) return;
      let idRaw = null;
      row.querySelectorAll("[data-pk]").forEach((el) => {
        const k = el.dataset.pk;
        if (k === "alive" || k === "docs") p[k] = k === "alive" ? el.value !== "Deceased" : el.checked;
        else if (k === "idm") idRaw = el.value.trim();
        else p[k] = el.value;
      });
      if (idRaw != null) {   // after the other fields, so a full SA ID can fill an empty birth date and gender
        if (idRaw && !/^\*/.test(idRaw)) { const sa = fromSaId(idRaw); if (sa) { if (!p.dob) p.dob = sa.dob; if (!p.gender) p.gender = sa.gender; } }
        p.idm = maskId(idRaw);
      }
    });
  };
  const read = () => { readForm(); readPeople(); };

  const paint = () => {
    const e = esc, hhLabel = x.hhChoices(f.hh);
    const living = people.filter((p) => p.alive !== false).length;
    const existing = hhRegMembers(f.hh);
    box.innerHTML = `<style>
      .ba-tabs{display:flex;gap:6px;margin:0 0 12px;flex-wrap:wrap;} .ba-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:0 14px;}
      .ba-line{border:1px solid var(--border);border-radius:10px;overflow:hidden;} .ba-row{display:grid;grid-template-columns:minmax(180px,1.5fr) 128px 140px 92px 150px minmax(170px,1.2fr);gap:6px;align-items:center;padding:8px 10px;border-top:1px solid var(--border);}
      .ba-sub{grid-column:1 / -1;display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:12.5px;padding-left:var(--ind,0px);} .ba-row .ba-sub input[type=text]{width:200px !important;} .ba-row .ba-sub input[type=checkbox]{width:auto !important;margin:0;}
      .ba-row .ba-sub label{display:inline-flex !important;gap:6px;align-items:center;margin:0 !important;font-weight:400 !important;text-transform:none !important;letter-spacing:0 !important;color:inherit !important;font-size:12.5px !important;white-space:nowrap;}
      .ba-row .ba-sub select{width:auto !important;}
      .ba-row:first-child{border-top:0;} .ba-row.head{background:var(--surface-2);font-size:11.5px;font-weight:700;color:var(--ink-muted);text-transform:uppercase;letter-spacing:.04em;}
      .ba-row input,.ba-row select{width:100%;min-width:0;font-size:13px;padding:5px 6px;} .ba-name{display:flex;align-items:center;gap:4px;} .ba-name .tw{color:var(--ink-muted);white-space:pre;font-family:monospace;}
      .ba-row.dead{background:color-mix(in srgb,var(--ink-muted) 7%,transparent);} .ba-flag{grid-column:1 / -1;font-size:12px;padding:0 0 0 var(--ind,0px);} .ba-flag.exact{color:var(--status-critical);} .ba-flag.possible{color:var(--status-warning);}
      .ba-acts{display:flex;gap:4px;white-space:nowrap;margin-left:auto;} .ba-acts button{padding:3px 9px;font-size:12px;min-height:0;}
      @media(max-width:980px){.ba-row{grid-template-columns:1fr 1fr;} .ba-row.head{display:none;}}
    </style>
    <div class="ba-tabs" role="tablist">
      <button type="button" class="btn small${st.tab === "people" ? " primary" : ""}" data-tab="people">People in this application (${people.length})</button>
      <button type="button" class="btn small${st.tab === "details" ? " primary" : ""}" data-tab="details">Applicant & claim</button>
      <button type="button" class="btn small${st.tab === "evidence" ? " primary" : ""}" data-tab="evidence">Evidence (${f.evidence.length}/${x.APP_EVIDENCE.length})</button>
      <button type="button" class="btn small${st.tab === "decision" ? " primary" : ""}" data-tab="decision">Status & decision</button>
    </div>
    ${st.readNote ? `<div class="illus-banner" role="status" style="display:block;margin-bottom:10px;">${st.readNote}</div>` : ""}
    <input type="file" id="ba-file" accept="application/pdf,.pdf,image/*" multiple hidden>
    <div ${st.tab === "details" ? "" : "hidden"}>${x.CAN_EDIT && isNew ? `<p class="hint" style="margin:0 0 8px;">Have the completed paper form? <button type="button" class="linkbtn" data-readform>Read it in</button> — the details and every person on it are filled in for you to check.</p>` : ""}<div class="ba-grid">
      <div class="field"><label>Application no.</label><input data-f="ref" type="text" value="${e(f.ref)}"></div>
      <div class="field"><label>Family making the application *</label><input data-f="family" type="text" value="${e(f.family)}" placeholder="e.g. the Mabuza family"></div>
      <div class="field"><label>Applicant (lodging it for the family)</label><input data-f="applicant" type="text" value="${e(f.applicant)}"></div>
      <div class="field"><label>Applicant's ID (only the last 4 digits are kept)</label><input data-f="idm" type="text" value="${e(f.idm)}"></div>
      <div class="field"><label>Contact number</label><input data-f="contact" type="text" value="${e(f.contact)}"></div>
      <div class="field"><label>Address</label><input data-f="address" type="text" value="${e(f.address)}"></div>
      <div class="field"><label>ODI they descend from</label><input data-f="odi" type="text" value="${e(f.odi)}"></div>
      <div class="field"><label>Existing ODI household they claim under (if any)</label><select data-f="hh">${hhLabel.options.map((o) => `<option${o === hhLabel.current ? " selected" : ""}>${e(o)}</option>`).join("")}</select></div>
      <div class="field"><label>Applicant's relationship to the ODI</label><input data-f="rel" type="text" value="${e(f.rel)}" placeholder="e.g. grandson"></div>
      <div class="field"><label>Lodged on</label><input data-f="lodged" type="date" value="${e(f.lodged)}"></div>
    </div></div>
    <div ${st.tab === "evidence" ? "" : "hidden"}>
      <p class="hint" style="margin:0 0 8px;">Tick what the CPA has received. Attach the documents with the paperclip in the list.</p>
      ${x.APP_EVIDENCE.map((ev) => `<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;padding:3px 0;"><input type="checkbox" data-ev value="${e(ev)}"${f.evidence.includes(ev) ? " checked" : ""}> ${e(ev)}${ev === x.APP_AFFIDAVIT ? ` <span class="pill critical" style="margin-left:4px;">required</span>` : ""}</label>`).join("")}
    </div>
    <div ${st.tab === "decision" ? "" : "hidden"}><div class="ba-grid">
      <div class="field"><label>Status</label><select data-f="status">${x.APP_STATUSES.map((s) => `<option${s === f.status ? " selected" : ""}>${e(s)}</option>`).join("")}</select></div>
      <div class="field"><label>Decision date</label><input data-f="decided" type="date" value="${e(f.decided)}"></div>
      <div class="field"><label>Decided at (meeting / resolution no.)</label><input data-f="dref" type="text" value="${e(f.dref)}"></div>
    </div><div class="field"><label>Notes — findings, follow-ups, reasons for the decision</label><textarea data-f="notes" rows="4" style="width:100%;">${e(f.notes)}</textarea></div></div>
    <div ${st.tab === "people" ? "" : "hidden"}>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:8px;">
        <span class="hint" style="flex:1;min-width:240px;">Everyone this application covers — from the ODI down to the youngest descendant, including deceased parents and grandparents who link them. ${people.length ? `<b>${living} living</b>${people.length - living ? `, ${people.length - living} deceased` : ""}.` : ""}</span>
        ${x.CAN_EDIT ? `<button type="button" class="btn small" data-readform title="A filled-in PDF of the application form, or photos / a scan of a form filled in by hand">Read a completed form</button>${people.some((p) => p.gen === "ODI") ? "" : `<button type="button" class="btn small" data-add="odi">+ Add the ODI</button>`}<button type="button" class="btn small primary" data-add="person">+ Add person</button>` : ""}
      </div>
      ${existing.length ? `<details style="margin-bottom:8px;"><summary class="hint" style="cursor:pointer;">${existing.length} people of household ${e(f.hh)} are already on the register — they can be chosen as a parent</summary>
        <div class="hint" style="padding:6px 0 0 14px;line-height:1.7;">${existing.map((m) => `${e(m[1])} · ${e(m[0])}${m[11] ? ` · ${e(m[11])}` : ""}`).join("<br>")}</div></details>` : ""}
      ${people.length ? `<div class="ba-line"><div class="ba-row head"><span>Full name</span><span>ID number</span><span>Date of birth</span><span>Gender</span><span>Generation</span><span>Parent</span></div>
        ${lineOrder(people).map(({ p, depth }) => personRow(p, depth)).join("")}</div>`
        : `<div class="state" style="padding:18px;"><p>No people yet. Start with the ODI, then add each child and grandchild in the line — or just add each person; you can set their parent later.</p></div>`}
      ${people.some((p) => p.added) ? `<p class="hint" style="margin-top:8px;">People with a member no. have been added to the register.</p>` : ""}
    </div>
    <div id="ba-msg" class="hint" style="margin-top:8px;"></div>`;
    wire();
  };
  const parentOptions = (p) => {
    const desc = new Set([p.id]); let grew = true;   // never offer a person's own descendants as their parent
    while (grew) { grew = false; people.forEach((q) => { if (q.parent && desc.has(q.parent) && !desc.has(q.id)) { desc.add(q.id); grew = true; } }); }
    const inApp = people.filter((q) => !desc.has(q.id)).map((q) => [q.id, `${q.name || "(no name)"}${q.gen ? ` · ${q.gen}` : ""}`]);
    const onReg = hhRegMembers(f.hh).map((m) => ["reg:" + m[0], `${m[1]} · ${m[0]} (register)`]);
    return [["", "— (top of the line)"], ...inApp, ...onReg];
  };
  const personRow = (p, depth) => {
    const e = esc, dis = x.CAN_EDIT && !p.added ? "" : " disabled";
    const m = personMatches(p, reg(), x.DATA.beneficiaryCentre.applications || [], r, f.hh);
    const readTag = p._read ? `<span class="pill ${p._read === "low" ? "critical" : p._read === "medium" ? "warning" : "neutral"}" title="Read from the uploaded form — check it against the paper" style="margin-left:6px;">${p._read === "form" ? "from form" : "AI " + e(p._read)}</span>` : "";
    return `<div class="ba-row${p.alive === false ? " dead" : ""}" data-pid="${e(p.id)}" style="--ind:${depth ? 14 + (depth - 1) * 16 : 0}px;${p._read ? "box-shadow:inset 3px 0 0 var(--status-warning);" : ""}">
      <span class="ba-name"><span class="tw">${depth ? "  ".repeat(depth - 1) + "└ " : ""}</span><input data-pk="name" type="text" value="${e(p.name)}" placeholder="Full name"${dis}></span>
      <input data-pk="idm" type="text" value="${e(p.idm)}" placeholder="13-digit ID"${dis}>
      <input data-pk="dob" type="date" value="${e(p.dob)}"${dis}>
      <select data-pk="gender"${dis}>${["", "Female", "Male"].map((g) => `<option${g === (p.gender || "") ? " selected" : ""}>${g}</option>`).join("")}</select>
      <select data-pk="gen"${dis}>${["", ...GENS].map((g) => `<option${g === (p.gen || "") ? " selected" : ""}>${g}</option>`).join("")}</select>
      <select data-pk="parent"${dis}>${parentOptions(p).map(([v, l]) => `<option value="${e(v)}"${v === (p.parent || "") ? " selected" : ""}>${e(l)}</option>`).join("")}</select>
      <div class="ba-sub"><label>Relationship to the applicant <input data-pk="rel" type="text" value="${e(p.rel)}" placeholder="e.g. self, son, grandmother"${dis}></label>
      <select data-pk="alive"${dis}><option${p.alive !== false ? " selected" : ""}>Living</option><option${p.alive === false ? " selected" : ""}>Deceased</option></select>
      <label><input data-pk="docs" type="checkbox"${p.docs ? " checked" : ""}${dis}> Certified ID / birth certificate received</label>
      <span class="ba-acts">${p.added ? `<span class="pill good mono">${e(p.added)}</span>` : x.CAN_EDIT ? `<button type="button" class="btn" data-child="${e(p.id)}" title="Add a child of this person">+ child</button><button type="button" class="btn" data-sib="${e(p.id)}" title="Add a brother or sister (same parent)">+ sibling</button><button type="button" class="btn danger" data-del="${e(p.id)}" title="Remove from this application" aria-label="Remove">×</button>` : ""}${readTag}</span></div>
      ${p.parentWritten ? `<div class="ba-flag possible">Parent written on the form as “${e(p.parentWritten)}” — not found in this application or the household; choose the parent above.</div>` : ""}
      ${p.note ? `<div class="ba-flag possible">Note from the scan: ${e(p.note)}</div>` : ""}
      ${m.map((q) => `<div class="ba-flag ${q.level}">${q.level === "exact" ? "⚠ Already" : "Possibly"} ${q.kind === "register" ? `on the register: ${e(q.name)} · ${e(q.ref || "no member no.")}${q.hh ? ` (${e(q.hh)})` : ""}` : `in application ${e(q.ref)} (${e(q.status)}): ${e(q.name)}`} — ${e(q.reason)}</div>`).join("")}
    </div>`;
  };
  const addPerson = (o) => { read(); const p = { id: uid(), name: "", idm: "", dob: "", gender: "", gen: "", parent: "", rel: "", alive: true, docs: false, ...o }; people.push(p); st.tab = "people"; paint(); const el = box.querySelector(`[data-pid="${p.id}"] [data-pk="name"]`); if (el) el.focus(); };
  const genAfter = (parentId) => {
    if (String(parentId).startsWith("reg:")) { const m = reg().find((q) => q[0] === parentId.slice(4)); const l = m ? genLevel(m[11]) : null; return l != null ? genOf(l + 1) : ""; }
    const pa = people.find((q) => q.id === parentId); const l = pa ? genLevel(pa.gen) : null; return l != null ? genOf(l + 1) : "";
  };
  const wire = () => {
    box.querySelectorAll("[data-readform]").forEach((b) => (b.onclick = () => { read(); box.querySelector("#ba-file").click(); }));
    const fi = box.querySelector("#ba-file"); if (fi) fi.onchange = () => { const fs = [...fi.files]; fi.value = ""; if (fs.length) readCompleted(fs); };
    box.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { read(); st.tab = b.dataset.tab; paint(); }));
    box.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => addPerson(b.dataset.add === "odi" ? { gen: "ODI", name: f.odi || "", alive: false, rel: "" } : {})));
    box.querySelectorAll("[data-child]").forEach((b) => (b.onclick = () => addPerson({ parent: b.dataset.child, gen: genAfter(b.dataset.child) })));
    box.querySelectorAll("[data-sib]").forEach((b) => (b.onclick = () => { const s = people.find((q) => q.id === b.dataset.sib); addPerson({ parent: s ? s.parent : "", gen: s ? s.gen : "", rel: "" }); }));
    box.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => {
      read(); const id = b.dataset.del, p = people.find((q) => q.id === id), kids = people.filter((q) => q.parent === id);
      kids.forEach((k) => (k.parent = p ? p.parent : ""));   // their children move up to the removed person's parent
      people.splice(people.indexOf(p), 1); paint();
    }));
    box.querySelectorAll("[data-pid] [data-pk]").forEach((el) => {
      const k = el.dataset.pk;
      if (k === "parent") el.addEventListener("change", () => { read(); const p = people.find((q) => q.id === el.closest("[data-pid]").dataset.pid); const g = genAfter(el.value); if (p && g && (!p.gen || p.gen !== "Spouse / other")) p.gen = g; paint(); });
      if (k === "idm") el.addEventListener("change", () => { read(); paint(); });
      if (k === "name" || k === "dob" || k === "alive") el.addEventListener("change", () => { read(); paint(); });
    });
  };
  /* ---- reading a completed form into this application ---- */
  const pendingFiles = [];
  const say = (html) => { st.readNote = html; paint(); };
  const readCompleted = async (files) => {
    const pdf = files.find((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    say("Reading the form…");
    let reading = null, how = "";
    try {
      if (pdf && files.length === 1) {
        const got = await readPdfFields(pdf);
        if (got.ours && got.any) { reading = fromFields(got.fields); how = "form"; }
      }
      if (!reading) {
        if (!x.scanForm) throw new Error("This form has no typed-in answers to read.");
        say("This looks like a printed form filled in by hand — reading it with AI (about a minute)…");
        const parts = [];
        for (const f of files.slice(0, 4)) {
          if ((f.type === "application/pdf" || /\.pdf$/i.test(f.name)) && f.size < 5e6) parts.push({ media_type: "application/pdf", data: await b64(f) });
          else parts.push({ media_type: "image/jpeg", data: await b64(await toPicture(f, 2400)) });
        }
        reading = fromAi(await x.scanForm(parts)); how = "ai";
      }
    } catch (err) {
      const m = (err && err.message) || String(err);
      say(/not_configured|ANTHROPIC/i.test(m + (err && err.code))
        ? "Reading handwritten forms needs the platform's AI reader, which isn't switched on yet. A filled-in PDF (typed in Adobe Reader, Edge or Chrome and saved) can always be read — or type the people in below."
        : `Couldn't read that form: ${esc(m)}`);
      return;
    }
    // application details: only fill what is still empty
    const A = reading.app, filled = [];
    for (const k of ["family", "applicant", "idm", "contact", "address", "odi", "rel", "ref", "lodged"]) if (A[k] && !String(f[k] || "").trim()) { f[k] = k === "idm" ? maskId(A[k]) : A[k]; filled.push(k); }
    if (A.hh && !f.hh) { const h = (x.DATA.beneficiaryCentre.households || []).find((y) => String(y[0]).toUpperCase() === String(A.hh).toUpperCase().replace(/\s+/g, "")); if (h) { f.hh = h[0]; filled.push("household"); } }
    const evNew = reading.evidence.filter((ev) => x.APP_EVIDENCE.includes(ev) && !f.evidence.includes(ev));
    f.evidence = [...f.evidence, ...evNew];
    if (reading.notes.length) f.notes = [f.notes, ...reading.notes].filter(Boolean).join("\n");
    const added = toPeople(reading, people, { saInfo: fromSaId, hhMembers: hhRegMembers(f.hh) });
    const me = String(f.applicant || "").trim().toLowerCase();
    added.forEach((p) => { if (me && p.name.trim().toLowerCase() === me) p.rel = "self"; });
    added.forEach((p) => { if (how === "form") p._read = "form"; people.push(p); });
    pendingFiles.push(...files);
    const low = added.filter((p) => p._read === "low").length, skipped = reading.members.filter((m) => String(m.name || "").trim()).length - added.length;
    st.tab = "people";
    say(`<b>Read ${how === "form" ? "from the filled-in PDF" : "with AI"}:</b> ${added.length} ${added.length === 1 ? "person" : "people"} added${skipped > 0 ? ` (${skipped} already on this application)` : ""}, ${filled.length} detail${filled.length === 1 ? "" : "s"} filled in, ${evNew.length} document${evNew.length === 1 ? "" : "s"} ticked.
      ${how === "ai" ? `Rows marked <b>AI</b> must be checked against the paper${low ? ` — <b>${low}</b> ${low === 1 ? "was" : "were"} hard to read` : ""}. ` : "Check the rows marked <b>from form</b>, then save. "}The form itself is filed with the application's documents when you save.`);
  };
  paint();
  if (opts.pickForm && x.CAN_EDIT) box.querySelector("#ba-file").click();

  const save = (after) => {
    read();
    if (!String(f.family || "").trim()) { st.tab = "details"; paint(); box.querySelector("#ba-msg").textContent = "Type the family making the application."; return false; }
    const unnamed = people.filter((p) => !String(p.name || "").trim());
    if (unnamed.length) { st.tab = "people"; paint(); box.querySelector("#ba-msg").textContent = `${unnamed.length} person${unnamed.length > 1 ? " has" : "s have"} no name — type it or remove the row.`; return false; }
    r[0] = f.ref || x.nextAppRef(); r[1] = f.family.trim(); r[2] = f.applicant; r[3] = maskId(f.idm); r[4] = f.contact; r[5] = f.address; r[6] = f.odi; r[7] = f.hh || "";
    r[8] = f.rel; r[10] = f.lodged; r[11] = f.evidence; r[12] = f.status;
    r[13] = f.decided || (x.APP_CLOSED.includes(f.status) && !r[13] ? new Date().toISOString().slice(0, 10) : f.decided); r[14] = f.dref; r[15] = f.notes;
    r[16] = people.map(({ _read, ...p }) => ({ ...p, idm: maskId(p.idm) }));
    r[9] = people.length ? people.filter((p) => p.alive !== false).length : r[9];
    if (isNew && !(x.DATA.beneficiaryCentre.applications || []).includes(r)) x.DATA.beneficiaryCentre.applications.push(r);
    const files = pendingFiles.splice(0);
    Promise.resolve(x.commit("beneficiary_applications")).then(() => { if (files.length && x.attachDocs) x.attachDocs(r, files); });
    close(); x.rerender(); if (after) after(); return true;
  };
  const sv = scrim.querySelector("#ba-save"); if (sv) sv.onclick = () => save();
  const fp = scrim.querySelector("#ba-formpdf");
  if (fp) fp.onclick = () => { read(); if (x.formPdf) x.formPdf(formValues(f, people), `Application form - ${f.family || f.ref || "new"}.pdf`); };
  const pr = scrim.querySelector("#ba-print"); if (pr) pr.onclick = () => { read(); x.printHtmlDoc(`Application ${f.ref || ""}`, summaryHtml(x, { ...f }, people)); };
  const ad = scrim.querySelector("#ba-add"); if (ad) ad.onclick = () => { if (save()) x.addApplicationPeople(r); };
}

/** A printable summary of the application and its people (family line). */
export function summaryHtml(x, f, people) {
  const e = esc, cpa = x.DATA.cpa.name || "";
  const row = (k, v) => (v ? `<tr><td style="width:34%;font-weight:600;">${e(k)}</td><td>${e(v)}</td></tr>` : "");
  return `<h1>Membership application ${e(f.ref || "")}</h1><p class="sub">${e(cpa)} — ${e(f.family || "")}</p>
    <h2>Applicant and claim</h2><table>${row("Family", f.family)}${row("Applicant", f.applicant)}${row("Applicant's ID", maskId(f.idm))}${row("Contact", f.contact)}${row("Address", f.address)}
    ${row("ODI claimed", f.odi)}${row("Household claimed under", f.hh)}${row("Relationship to the ODI", f.rel)}${row("Lodged", f.lodged)}${row("Status", f.status)}${row("Decision", [f.decided, f.dref].filter(Boolean).join(" · "))}</table>
    <h2>People in this application (${people.length}; ${people.filter((p) => p.alive !== false).length} living)</h2>
    <table><tr><th>Name</th><th>ID</th><th>Born</th><th>Gender</th><th>Generation</th><th>Relationship</th><th>Alive</th><th>Docs</th><th>Member no.</th></tr>
    ${lineOrder(people).map(({ p, depth }) => `<tr><td style="padding-left:${6 + depth * 14}px;">${depth ? "└ " : ""}${e(p.name)}</td><td>${e(maskId(p.idm))}</td><td>${e(p.dob)}</td><td>${e(p.gender)}</td><td>${e(p.gen)}</td><td>${e(p.rel)}</td><td>${p.alive === false ? "Deceased" : "Yes"}</td><td>${p.docs ? "✓" : ""}</td><td>${e(p.added || "")}</td></tr>`).join("")}</table>
    <h2>Evidence received (${(f.evidence || []).length}/${x.APP_EVIDENCE.length})</h2><ul>${x.APP_EVIDENCE.map((ev) => `<li>${(f.evidence || []).includes(ev) ? "☑" : "☐"} ${e(ev)}</li>`).join("")}</ul>
    ${f.notes ? `<h2>Notes</h2><p>${e(f.notes).replace(/\n/g, "<br>")}</p>` : ""}`;
}

const b64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1] || ""); fr.onerror = rej; fr.readAsDataURL(blob); });
/** This application as values for the paper form's fields (application-form-pdf.js), so it prints already filled in. */
export function formValues(f, people) {
  const v = { family_name: f.family, applicant_name: f.applicant, applicant_id: maskId(f.idm), contact: f.contact, address: f.address, claimed_odi: f.odi,
    household_ref: f.hh, relationship: f.rel, office_application_no: f.ref, office_date_received: f.lodged, members_count: people.filter((p) => p.alive !== false).length || "" };
  const ordered = lineOrder(people).map((o) => o.p), nameOf = (id) => (people.find((q) => q.id === id) || {}).name || "";
  ordered.slice(0, MEMBER_ROWS).forEach((p, i) => {
    const n = i + 1;
    Object.assign(v, { [`member${n}_name`]: p.name, [`member${n}_id`]: maskId(p.idm), [`member${n}_dob`]: p.dob, [`member${n}_gender`]: p.gender ? p.gender[0] : "",
      [`member${n}_relationship`]: p.gen && p.gen !== "Spouse / other" ? p.gen : p.rel, [`member${n}_parent`]: String(p.parent || "").startsWith("reg:") ? p.parent.slice(4) : nameOf(p.parent),
      [`member${n}_alive`]: p.alive === false ? "No" : "Yes" });
  });
  FORM_EVIDENCE.forEach((ev, i) => { if ((f.evidence || []).includes(ev)) v[`evidence_${i + 1}`] = true; });
  return v;
}
