/* CPA360 — read a completed "Application for membership" form back into a New Application.
   Two ways in, one result:
     · a filled-in PDF (typed into in Adobe Reader, Edge or Chrome and saved) — its form fields are read on this
       computer with pdf.js: exact, instant, nothing leaves the browser;
     · a printed form filled in by hand, then scanned or photographed — read by the scan-family-tree Edge Function in
       mode "application" (AI), which returns the same answers.
   Both become { app:{…application fields}, people:[…], evidence:[labels], notes:[…] } — fields that are only
   suggestions until the person capturing checks them against the paper and saves. The people get a generation from
   the "relation to ODI" column and a parent from the "parent's name" column (matched against the other people on the
   form, then against the household's members on the register). */
import { loadPdfJs } from "./pdf-table.js";
import { FORM_EVIDENCE, MEMBER_ROWS } from "./application-form-pdf.js";
import { nameSimilarity } from "./family-tree-logic.js";

const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
const uid = () => "p" + Math.random().toString(36).slice(2, 9);
const genOf = (n) => (n === 0 ? "ODI" : n >= 1 && n <= 7 ? `${n}${["", "st", "nd", "rd"][n] || "th"} Descendant` : "");

/** Filled-in PDF → { fieldName: value } (text as typed; tick-boxes → true). null if it has no filled-in fields. */
export async function readPdfFields(file) {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out = {};
  let any = false, ours = false;
  const objs = typeof doc.getFieldObjects === "function" ? await doc.getFieldObjects() : null;
  const take = (name, v, isBox) => {
    if (name === "family_name" || /^member1_/.test(name)) ours = true;
    if (isBox) { if (v && v !== "Off") { out[name] = true; any = true; } return; }
    const t = clean(v); if (t) { out[name] = t; any = true; }
  };
  if (objs) {
    for (const [name, arr] of Object.entries(objs)) for (const f of arr || []) take(name, f.value, f.type === "checkbox" || f.type === "radiobutton");
  } else {
    for (let i = 1; i <= doc.numPages; i++) for (const a of await (await doc.getPage(i)).getAnnotations()) if (a.fieldName) take(a.fieldName, a.fieldValue, a.checkBox);
  }
  if (!ours) return { ours: false, any, fields: out };
  return { ours: true, any, fields: out };
}

/** Form fields → the normalised reading. */
export function fromFields(F) {
  const app = {
    family: F.family_name, applicant: F.applicant_name, idm: F.applicant_id, contact: F.contact, address: F.address,
    odi: F.claimed_odi, hh: F.household_ref, rel: F.relationship, ref: F.office_application_no, lodged: isoDate(F.office_date_received || F.declaration_date),
  };
  const members = [];
  for (let i = 1; i <= MEMBER_ROWS + 20; i++) {
    const m = { name: F[`member${i}_name`], id: F[`member${i}_id`], dob: F[`member${i}_dob`], gender: F[`member${i}_gender`], relation: F[`member${i}_relationship`], parent: F[`member${i}_parent`], alive: F[`member${i}_alive`] };
    if (Object.values(m).some((v) => clean(v))) members.push(m);
  }
  const evidence = FORM_EVIDENCE.filter((_, i) => F[`evidence_${i + 1}`] === true);
  const notes = [];
  if (F.email) notes.push(`E-mail: ${F.email}`);
  if (F.applicant_dob) notes.push(`Applicant's date of birth: ${F.applicant_dob}`);
  if (F.descent) notes.push(`Descent from the ODI (as written on the form): ${F.descent}`);
  if (F.previous) notes.push(`Previous applications / other listings: ${F.previous}`);
  if (F.evidence_other && F.evidence_other_list) notes.push(`Other documents attached: ${F.evidence_other_list}`);
  if (F.members_count) notes.push(`Form says the application covers ${F.members_count} people.`);
  return { app, members, evidence, notes };
}

/** The AI reading (scan-family-tree, mode "application") → the normalised reading. */
export function fromAi(out) {
  const a = out.application || {};
  const app = { family: a.family_name, applicant: a.applicant_name, idm: a.applicant_id, contact: a.contact, address: a.address, odi: a.claimed_odi, hh: a.household_ref, rel: a.relationship_to_odi, lodged: isoDate(a.date) };
  const members = (out.people || []).map((p) => ({ name: p.full_name, id: p.id_number, dob: p.date_of_birth, gender: p.gender, relation: p.relation_to_odi, parent: p.parent_name, alive: p.alive, conf: p.confidence, note: p.notes }));
  const evidence = (out.evidence_ticked || []).map((n) => FORM_EVIDENCE[n - 1]).filter(Boolean);
  const notes = [];
  if (a.email) notes.push(`E-mail: ${a.email}`);
  if (a.descent) notes.push(`Descent from the ODI (as written on the form): ${a.descent}`);
  if (a.previous) notes.push(`Previous applications / other listings: ${a.previous}`);
  if (out.document_notes) notes.push(`Scan: ${out.document_notes}`);
  return { app, members, evidence, notes };
}

/** "12/03/1984", "1984-03-12", "12 March 1984" → "1984-03-12" (else ""). */
export function isoDate(s) {
  s = clean(s); if (!s) return "";
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (m) { let y = +m[3]; if (y < 100) y += y > new Date().getFullYear() % 100 ? 1900 : 2000; return ok(y, +m[2], +m[1]); }
  const d = Date.parse(s.replace(/(\d)(st|nd|rd|th)\b/i, "$1"));
  if (!isNaN(d)) { const x = new Date(d); return ok(x.getFullYear(), x.getMonth() + 1, x.getDate()); }
  return "";
  function ok(y, mo, dd) { const t = new Date(Date.UTC(y, mo - 1, dd)); return y > 1850 && t.getUTCMonth() === mo - 1 && t.getUTCDate() === dd ? `${y}-${String(mo).padStart(2, "0")}-${String(dd).padStart(2, "0")}` : ""; }
}
/** "grandson", "2nd descendant", "ODI", "wife" → generation level (0 = ODI) or null. */
export function levelFromRelation(s) {
  const t = clean(s).toLowerCase();
  if (!t) return null;
  if (/^(the )?odi\b|original (dispossessed|dweller)|\bhimself\b|\bherself\b/.test(t)) return 0;
  const n = /(\d)\s*(st|nd|rd|th)?\s*(desc|gen)/.exec(t); if (n) return +n[1];
  if (/wife|husband|spouse|in-?law|makoti/.test(t)) return -1;
  const greats = (t.match(/great/g) || []).length;
  if (/grand\s*-?\s*(son|daughter|child|kid)/.test(t)) return 2 + greats;
  if (/\b(son|daughter|child|children|kid)\b/.test(t)) return 1;
  return null;
}
const sexOf = (s) => { const t = clean(s).toLowerCase(); return /^(m|male|man|boy|son)$/.test(t) ? "Male" : /^(f|female|woman|girl|daughter)$/.test(t) ? "Female" : ""; };
const aliveOf = (v) => { if (v === false) return false; if (v === true) return true; const t = clean(v).toLowerCase(); return /^(n|no|deceased|dead|late|died|passed|†|d)/.test(t) ? false : true; };

/** The normalised reading → people for the application (generation + parent worked out), skipping anyone already in
    `existing` (same name). ctx: { saInfo(id) → {dob, gender}|null, register members of the household [ref, name, …, role at 11] } */
export function toPeople(reading, existing = [], ctx = {}) {
  const hhMembers = ctx.hhMembers || [];
  const people = reading.members.filter((m) => clean(m.name)).map((m) => {
    const id = clean(m.id).replace(/\s/g, ""), sa = ctx.saInfo ? ctx.saInfo(id) : null;   // the full ID is only used here, then masked
    const lvl = levelFromRelation(m.relation);
    return {
      id: uid(), name: clean(m.name), idm: id.length > 4 ? "*".repeat(id.length - 4) + id.slice(-4) : id, dob: isoDate(m.dob) || (sa && sa.dob) || "", gender: sexOf(m.gender) || (sa && sa.gender) || "",
      gen: lvl === -1 ? "Spouse / other" : lvl != null ? genOf(lvl) : "", parent: "", rel: "", alive: aliveOf(m.alive), docs: false,
      _parentName: clean(m.parent), _read: m.conf || "form",
      ...((m.note || (clean(m.relation) && lvl == null)) ? { note: [clean(m.relation) && lvl == null ? `Relation to the ODI written as “${clean(m.relation)}”` : "", clean(m.note)].filter(Boolean).join(" · ") } : {}),
    };
  });
  const level = (g) => (g === "ODI" ? 0 : (/^(\d)/.exec(g || "") || [])[1] ? +/^(\d)/.exec(g)[1] : null);
  const best = (name, pool, key) => { let b = null, s = 0; for (const c of pool) { const v = nameSimilarity(name, key(c)); if (v > s) { s = v; b = c; } } return s >= 0.86 ? b : null; };
  for (const p of people) {
    if (!p._parentName) continue;
    const inForm = best(p._parentName, people.filter((q) => q !== p), (q) => q.name);
    if (inForm) { p.parent = inForm.id; continue; }
    const onReg = best(p._parentName, hhMembers, (r) => r[1]);
    if (onReg) p.parent = "reg:" + onReg[0];
  }
  // generation from the parent when the relation column didn't say; the ODI when someone's relation is ODI
  for (let pass = 0; pass < 8; pass++) for (const p of people) {
    if (p.gen) continue;
    const par = p.parent && !p.parent.startsWith("reg:") ? people.find((q) => q.id === p.parent) : null;
    const reg = p.parent && p.parent.startsWith("reg:") ? hhMembers.find((r) => "reg:" + r[0] === p.parent) : null;
    const pl = par ? level(par.gen) : reg ? level(reg[11]) : null;
    if (pl != null) p.gen = genOf(pl + 1);
  }
  // anyone already on the application is kept as it is; their children on the form hang under the existing entry
  const same = (p) => existing.find((q) => nameSimilarity(q.name, p.name) >= 0.97);
  const dropped = new Map(people.filter(same).map((p) => [p.id, same(p).id]));
  return people.filter((p) => !dropped.has(p.id)).map(({ _parentName, ...p }) => ({
    ...p, parent: dropped.get(p.parent) || p.parent, ...(!p.parent && _parentName ? { parentWritten: _parentName } : {}),
  }));
}
