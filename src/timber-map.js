// CPA360 — Timber map (Land & Assets → Timber Map)
// Shows a CPA's aerial maps with its land compartments outlined, and the permits linked to each compartment
// (permits.compartment_id). Built from the timber-map module design (timber-map.js / 01_land_compartments.sql),
// with the tools to set it up inside the platform: upload an aerial map, trace a compartment's outline by clicking
// round it, set the map's scale from a compartment with a surveyed area, and add compartments.
// Framework-free ES module.
//
//   const unmount = await mountTimberMap(el, { supabase, orgId, canEdit, onOpenPermit(id), onNewPermit(comp), toast });
//
// Tables: land_maps (image in the cpa-docs bucket at image_path, width/height in pixels, ha_per_px2 scale),
// land_compartments (rings: { mapKey: [[[x,y],…], …] } in that map's pixel coordinates), permits.compartment_id.

const KIND = {
  timber: { label: "Timber", fill: "rgba(255,138,31,.32)", stroke: "#ff8a1f" },
  possible_timber: { label: "Possible timber", fill: "rgba(255,138,31,.14)", stroke: "#ffb066" },
  orchard: { label: "Orchard", fill: "rgba(89,199,255,.2)", stroke: "#59c7ff" },
  grazing: { label: "Grazing", fill: "rgba(140,220,120,.2)", stroke: "#8cdc78" },
  cleared: { label: "Cleared / quarry", fill: "rgba(255,255,255,.18)", stroke: "#dddddd" },
  not_timber: { label: "Not timber", fill: "rgba(0,0,0,.25)", stroke: "#99aaaa" },
  other: { label: "Other", fill: "rgba(200,200,200,.15)", stroke: "#bbbbbb" },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** polygon area in px² (shoelace) */
export const area = (p) => Math.abs(p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0)) / 2;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const isActive = (p) => (p.workflow_stage === "Issued" || p.status === "Valid") && (!p.valid_to || p.valid_to >= today());
const r1 = (n) => Math.round(n * 10) / 10;

const CSS = `
.tm{--tm-acc:#ff8a1f;--tm-mute:var(--ink-muted,#6b7a73);--tm-line:var(--border,rgba(127,127,127,.25));--tm-card:var(--surface-2,rgba(127,127,127,.08))}
.tm *{box-sizing:border-box;min-width:0}
.tm-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.tm-zoom{margin-inline-start:auto;display:flex;gap:6px}
.tm-frame{overflow:auto;border-radius:12px;background:#111;max-height:72vh;position:relative}
.tm-canvas{position:relative;width:100%}.tm-canvas img{display:block;width:100%;height:auto;user-select:none;-webkit-user-drag:none}
.tm-canvas svg{position:absolute;inset:0;width:100%;height:100%}
.tm-draw svg{cursor:crosshair}
.tm polygon{cursor:pointer;stroke-width:3;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.tm polygon.sel{stroke:#fff!important;stroke-width:5}
.tm-lbl{fill:#fff;paint-order:stroke;stroke:#000;stroke-width:4px;font-weight:700;pointer-events:none;font-family:Arial,sans-serif}
.tm-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:20px;margin-top:18px}
@media(min-width:900px){.tm-grid{grid-template-columns:minmax(0,5fr) minmax(0,6fr)}}
.tm-panel{background:var(--tm-card);border-radius:12px;padding:16px}
.tm h3{margin:0 0 4px;font-size:20px}.tm-mute{color:var(--tm-mute);font-size:13.5px}
.tm table{width:100%;border-collapse:collapse;font-size:14px}
.tm th{text-align:start;color:var(--tm-mute);font-weight:600;padding:6px;border-bottom:1px solid var(--tm-line)}
.tm td{padding:8px 6px;border-bottom:1px solid var(--tm-line);vertical-align:top}
.tm tbody tr{cursor:pointer}.tm tbody tr.sel{background:var(--tm-card)}
.tm-dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-inline-end:6px;vertical-align:middle}
.tm-form{display:grid;grid-template-columns:1fr 1fr;gap:8px 10px;margin-top:10px}
.tm-form label{display:flex;flex-direction:column;gap:3px;font-size:12.5px;color:var(--tm-mute);margin:0;text-transform:none;letter-spacing:0;font-weight:600}
.tm-form input,.tm-form select,.tm-form textarea{font:inherit;font-size:14px;color:var(--ink,inherit)}
.tm-form .full{grid-column:1/-1}
.tm-perm{border-top:1px solid var(--tm-line);padding:8px 0;cursor:pointer}
.tm-hint{background:#fff6e5;color:#5a3b00;border:1px solid #e8c468;border-radius:10px;padding:8px 12px;font-size:13.5px;margin-bottom:10px}
`;

export async function mountTimberMap(el, opts) {
  const { supabase, orgId, bucket = "cpa-docs", canEdit = false, onOpenPermit, onNewPermit, toast = () => {} } = opts || {};
  if (!el || !supabase || !orgId) throw new Error("mountTimberMap needs el, supabase and orgId");
  if (!document.getElementById("tm-css")) { const st = document.createElement("style"); st.id = "tm-css"; st.textContent = CSS; document.head.appendChild(st); }
  const S = { maps: [], comps: [], permits: [], urls: {}, map: null, sel: null, zoom: 1, alive: true, draw: null, panel: "", note: "" };
  el.classList.add("tm");
  el.innerHTML = '<p class="tm-mute">Loading the timber map…</p>';

  async function load() {
    const [m, c, p] = await Promise.all([
      supabase.from("land_maps").select("*").eq("org_id", orgId).order("sort"),
      supabase.from("land_compartments").select("*").eq("org_id", orgId).order("sort"),
      supabase.from("permits").select("id,name,permit_number,application_ref,permit_type,commodity,status,workflow_stage,valid_to,applicant_name,quantity,species,compartment_id")
        .eq("org_id", orgId).not("compartment_id", "is", null),
    ]);
    const err = m.error || c.error || p.error;
    if (err) throw err;
    S.maps = m.data || []; S.comps = c.data || []; S.permits = p.data || [];
    for (const mp of S.maps) {
      if (S.urls[mp.key]) continue;
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(mp.image_path, 3600);
      if (!error && data) S.urls[mp.key] = data.signedUrl;
    }
    if (!S.map || !S.maps.find((x) => x.key === S.map)) S.map = S.maps[0]?.key || null;
  }
  const mapOf = () => S.maps.find((x) => x.key === S.map);
  const outlineHa = (c, mp) => { const rings = c.rings?.[mp.key]; return rings?.length && mp.ha_per_px2 ? r1(rings.reduce((s, r) => s + area(r), 0) * +mp.ha_per_px2) : null; };
  const haOf = (c) => {
    if (c.measured_ha != null) return { v: +c.measured_ha, basis: "measured" };
    if (c.est_ha != null) return { v: +c.est_ha, basis: "estimated" };
    for (const mp of S.maps) { const v = outlineHa(c, mp); if (v != null) return { v, basis: "from outline" }; }
    return null;
  };
  const permitsOf = (id) => S.permits.filter((p) => p.compartment_id === id);
  const kindOf = (c) => KIND[c.kind] || KIND.other;

  function render() {
    if (!S.alive) return;
    const mp = mapOf();
    const timber = S.comps.filter((c) => c.kind === "timber");
    const totalHa = timber.reduce((s, c) => s + (haOf(c)?.v || 0), 0);
    const active = S.permits.filter(isActive).length;
    const fs = mp ? Math.round(mp.width / 75) : 20;
    const shapes = mp ? S.comps.filter((c) => c.rings?.[mp.key]?.length).map((c) => {
      const k = kindOf(c), rings = c.rings[mp.key];
      const big = rings.reduce((a, r) => (r.length > a.length ? r : a));
      const cx = big.reduce((s, q) => s + q[0], 0) / big.length, cy = big.reduce((s, q) => s + q[1], 0) / big.length;
      return rings.map((r) => `<polygon tabindex="0" data-id="${esc(c.id)}" class="${S.sel === c.id ? "sel" : ""}" points="${r.map((q) => q.join(",")).join(" ")}" fill="${k.fill}" stroke="${k.stroke}"><title>${esc(c.name)} — ${esc(k.label)}</title></polygon>`).join("")
        + `<text class="tm-lbl" x="${cx}" y="${cy}" text-anchor="middle" font-size="${fs}">${esc(c.name)}</text>`;
    }).join("") : "";
    const drawing = S.draw ? `<polyline points="${S.draw.pts.map((q) => q.join(",")).join(" ")}" fill="rgba(255,255,255,.15)" stroke="#fff" stroke-width="3" vector-effect="non-scaling-stroke" stroke-dasharray="8 6"/>`
      + S.draw.pts.map((q) => `<circle cx="${q[0]}" cy="${q[1]}" r="${Math.max(4, fs / 4)}" fill="#ff8a1f" stroke="#fff" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join("") : "";
    const drawC = S.draw && S.comps.find((x) => x.id === S.draw.id);
    el.innerHTML = `
      <div class="tm-bar">
        ${S.maps.map((x) => `<button type="button" class="btn small${x.key === S.map ? " primary" : ""}" data-map="${esc(x.key)}" aria-pressed="${x.key === S.map}">${esc(x.title)}</button>`).join("")}
        ${canEdit ? `<button type="button" class="btn small" data-act="add-map">+ Add aerial map</button>` : ""}
        ${mp ? `<div class="tm-zoom"><button type="button" class="btn small" data-z="out" aria-label="Zoom out">−</button><button type="button" class="btn small" data-z="fit">Fit</button><button type="button" class="btn small" data-z="in" aria-label="Zoom in">+</button></div>` : ""}
      </div>
      ${S.note ? `<div class="tm-hint" role="status">${S.note}</div>` : ""}
      ${S.panel === "add-map" ? addMapHtml() : ""}
      <p class="tm-mute" style="margin:0 0 8px">Timber: <b>${timber.length}</b> compartment${timber.length === 1 ? "" : "s"} · about <b>${Math.round(totalHa).toLocaleString("en-ZA")}</b> ha · <b>${active}</b> active permit${active === 1 ? "" : "s"} linked
        ${mp ? ` · map scale: ${mp.ha_per_px2 ? "set" : `<b>not set</b>${canEdit ? ` — <button type="button" class="linkbtn" data-act="scale">set it from a surveyed compartment</button>` : ""}`}` : ""}</p>
      ${mp ? `<div class="tm-frame"><div class="tm-canvas${S.draw ? " tm-draw" : ""}" style="width:${S.zoom * 100}%">
        <img src="${esc(S.urls[mp.key] || "")}" alt="${esc(mp.title)}" draggable="false">
        <svg viewBox="0 0 ${+mp.width} ${+mp.height}" data-svg>${shapes}${drawing}</svg>
      </div></div>${mp.source_note ? `<p class="tm-mute" style="margin:6px 0 0;">${esc(mp.source_note)}</p>` : ""}${S.draw ? `<div class="tm-hint" style="margin-top:10px;"><b>Tracing ${esc(drawC ? drawC.name : "")}${S.draw.add ? " (another part)" : ""}:</b> click round the edge of the area on the map, point by point. ${S.draw.pts.length} point${S.draw.pts.length === 1 ? "" : "s"} so far.
        <span style="display:inline-flex;gap:6px;margin-inline-start:8px;flex-wrap:wrap;"><button type="button" class="btn small primary" data-act="draw-done"${S.draw.pts.length < 3 ? " disabled" : ""}>Finish outline</button><button type="button" class="btn small" data-act="draw-undo"${S.draw.pts.length ? "" : " disabled"}>Undo point</button><button type="button" class="btn small" data-act="draw-cancel">Cancel</button></span></div>` : ""}`
        : `<div class="tm-panel"><b>No aerial map yet.</b><p class="tm-mute" style="margin:4px 0 0;">${canEdit ? "Add a photo or scan of the farm's aerial / GIS map, then trace each compartment on it." : "An editor can add the farm's aerial map here."} The compartments below are already on record.</p></div>`}
      <div class="tm-grid">
        <div class="tm-panel" data-detail>${detailHtml()}</div>
        <div>
          <table><thead><tr><th>Compartment</th><th>Portion</th><th>Type</th><th>ha</th><th>Permits</th></tr></thead><tbody>
          ${S.comps.map((c) => { const h = haOf(c), k = kindOf(c), ps = permitsOf(c.id), act = ps.filter(isActive).length;
            return `<tr data-id="${esc(c.id)}" class="${S.sel === c.id ? "sel" : ""}"><td><b>${esc(c.name)}</b>${mp && !c.rings?.[mp.key]?.length ? `<div class="tm-mute" style="font-size:12px;">not traced on this map</div>` : ""}</td><td>${esc(c.portion || "")}</td>
              <td><span class="tm-dot" style="background:${k.stroke}"></span>${esc(k.label)}</td><td>${h ? `${h.basis === "measured" ? "" : "≈ "}${h.v.toLocaleString("en-ZA")}` : "—"}</td>
              <td>${ps.length ? `${ps.length}${act ? ` <span class="tm-mute">(${act} active)</span>` : ""}` : `<span class="tm-mute">—</span>`}</td></tr>`; }).join("")
            || `<tr><td colspan="5" class="tm-mute">No compartments yet.</td></tr>`}
          </tbody></table>
          <div class="tm-bar" style="margin-top:12px">${canEdit ? `<button type="button" class="btn small" data-act="add-comp">+ Add compartment</button>` : ""}<button type="button" class="btn small" data-act="csv">Download CSV</button></div>
          ${S.panel === "add-comp" ? addCompHtml() : ""}
        </div>
      </div>`;
  }

  function detailHtml() {
    const c = S.comps.find((x) => x.id === S.sel);
    if (!c) return '<p class="tm-mute" style="margin:0;">Tap a compartment on the map or in the table.</p>';
    const mp = mapOf(), h = haOf(c), ps = permitsOf(c.id), timberish = c.kind === "timber" || c.kind === "possible_timber";
    const traced = mp && c.rings?.[mp.key]?.length, oh = mp ? outlineHa(c, mp) : null;
    return `
      <h3>${esc(c.name)}</h3>
      <p class="tm-mute" style="margin:0 0 6px;">${esc(c.portion || "")}${c.portion ? " · " : ""}${h ? (h.basis === "measured" ? `${h.v} ha (measured)` : `≈ ${h.v} ha (${h.basis})`) : "area unknown"} · ${esc(kindOf(c).label)}${c.species ? ` · ${esc(c.species)}` : ""}${oh != null && h && h.basis !== "from outline" ? ` · outline ≈ ${oh} ha` : ""}</p>
      ${c.notes ? `<p style="margin:6px 0;">${esc(c.notes)}</p>` : ""}
      ${mp && canEdit ? `<div class="tm-bar" style="margin:8px 0 0;">${traced
        ? `<button type="button" class="btn small" data-act="draw">Redraw outline</button><button type="button" class="btn small" data-act="draw-add">Add another part</button><button type="button" class="btn small" data-act="draw-clear">Remove outline</button>`
        : `<button type="button" class="btn small primary" data-act="draw">Trace on this map</button>`}</div>` : ""}
      <h4 style="margin:14px 0 4px">Permits (${ps.length})</h4>
      ${ps.length ? ps.map((p) => `<div class="tm-perm" data-permit="${esc(p.id)}"><b>${esc(p.permit_number || p.application_ref || p.name)}</b> · ${esc(p.permit_type || p.commodity || "")} <span class="tm-mute">· ${esc(p.workflow_stage || p.status || "")}${p.valid_to ? ` · to ${esc(p.valid_to)}` : ""}${isActive(p) ? " · active" : ""}</span>${p.applicant_name ? `<div class="tm-mute">${esc(p.applicant_name)}${p.quantity ? " · " + esc(p.quantity) : ""}</div>` : ""}</div>`).join("") : '<p class="tm-mute" style="margin:0;">No permits linked yet.</p>'}
      ${timberish && canEdit && onNewPermit ? `<div class="tm-bar" style="margin-top:10px"><button type="button" class="btn small primary" data-act="new-permit">New timber permit for this compartment</button></div>` : ""}
      ${canEdit ? `<form class="tm-form" data-form>
        <label>Type<select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}"${c.kind === k ? " selected" : ""}>${esc(v.label)}</option>`).join("")}</select></label>
        <label>Species<input name="species" value="${esc(c.species)}" placeholder="e.g. pine, gum, wattle"></label>
        <label>Measured ha<input name="measured_ha" inputmode="decimal" value="${esc(c.measured_ha)}" placeholder="from survey / SG diagram"></label>
        <label>Estimated ha<input name="est_ha" inputmode="decimal" value="${esc(c.est_ha)}"></label>
        <label>Portion<input name="portion" value="${esc(c.portion)}"></label>
        <label>Name<input name="name" value="${esc(c.name)}" required></label>
        <label class="full">GPS points (one "lat, lon" per line)<textarea name="gps" rows="3">${esc((c.gps_points || []).map((q) => q.join(", ")).join("\n"))}</textarea></label>
        <label class="full">Notes<textarea name="notes" rows="2">${esc(c.notes)}</textarea></label>
        <div class="full tm-bar"><button class="btn small primary" type="submit">Save compartment</button><span class="tm-mute" data-fmsg></span></div>
      </form>` : ""}`;
  }
  const addMapHtml = () => `<div class="tm-panel" style="margin-bottom:12px;"><b>Add an aerial map</b>
    <p class="tm-mute" style="margin:4px 0 8px;">A photo or scan of the farm's aerial / GIS map (JPG or PNG). Compartments are traced on top of it, so keep the whole farm in the picture.</p>
    <div class="tm-form"><label class="full">Map image<input type="file" accept="image/jpeg,image/png,image/webp" data-mapfile></label>
      <label>Title<input data-maptitle placeholder="e.g. Elandshoek 302 JT: whole farm"></label>
      <label>Source / accuracy note<input data-mapnote placeholder="e.g. Photographed printout of the GIS map"></label>
      <div class="full tm-bar"><button type="button" class="btn small primary" data-act="add-map-go">Upload map</button><button type="button" class="btn small" data-act="panel-close">Cancel</button><span class="tm-mute" data-mapmsg></span></div></div></div>`;
  const addCompHtml = () => `<div class="tm-panel" style="margin-top:10px;"><b>Add a compartment</b>
    <div class="tm-form"><label>Name<input data-cname placeholder="e.g. Portion 18"></label><label>Portion (cadastral)<input data-cportion placeholder="e.g. RE/18/302"></label>
      <label>Type<select data-ckind>${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join("")}</select></label><label>Estimated ha<input data-cha inputmode="decimal"></label>
      <div class="full tm-bar"><button type="button" class="btn small primary" data-act="add-comp-go">Add${mapOf() ? " and trace it" : ""}</button><button type="button" class="btn small" data-act="panel-close">Cancel</button><span class="tm-mute" data-cmsg></span></div></div></div>`;

  const num = (v) => (String(v ?? "").trim() === "" ? null : Number(String(v).replace(",", ".")));
  async function saveCompartment(form) {
    const c = S.comps.find((x) => x.id === S.sel); if (!c) return;
    const f = new FormData(form);
    const gps = String(f.get("gps") || "").split("\n").map((l) => l.split(/[,;\s]+/).filter(Boolean).map(Number)).filter((q) => q.length === 2 && q.every(Number.isFinite));
    const patch = { kind: f.get("kind"), species: String(f.get("species") || "").trim() || null, measured_ha: num(f.get("measured_ha")), est_ha: num(f.get("est_ha")),
      portion: String(f.get("portion") || "").trim() || null, name: String(f.get("name") || "").trim() || c.name, gps_points: gps.length ? gps : null, notes: String(f.get("notes") || "").trim() || null };
    if ([patch.measured_ha, patch.est_ha].some((v) => v != null && !Number.isFinite(v))) { el.querySelector("[data-fmsg]").textContent = "Hectares must be numbers."; return; }
    el.querySelector("[data-fmsg]").textContent = "Saving…";
    const { error } = await supabase.from("land_compartments").update(patch).eq("id", c.id).eq("org_id", orgId);
    if (error) { el.querySelector("[data-fmsg]").textContent = "Couldn't save: " + error.message; return; }
    Object.assign(c, patch); toast("Compartment saved."); render();
  }
  async function saveRings(c, rings, also = {}) {
    const mp = mapOf(), next = { ...(c.rings || {}) };
    if (rings && rings.length) next[mp.key] = rings; else delete next[mp.key];
    const patch = { rings: next, ...also };
    const { error } = await supabase.from("land_compartments").update(patch).eq("id", c.id).eq("org_id", orgId);
    if (error) { toast("Couldn't save the outline: " + error.message, true); return false; }
    Object.assign(c, patch); return true;
  }
  async function addMap() {
    const file = el.querySelector("[data-mapfile]").files[0], msg = el.querySelector("[data-mapmsg]");
    const title = el.querySelector("[data-maptitle]").value.trim() || (file && file.name.replace(/\.\w+$/, "")) || "Aerial map";
    if (!file) { msg.textContent = "Choose the map image first."; return; }
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { msg.textContent = "Please choose a JPG, PNG or WebP image."; return; }
    if (file.size > 25e6) { msg.textContent = "That image is very large — please use one under 25 MB."; return; }
    msg.textContent = "Uploading…";
    const dims = await new Promise((res) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { res([im.naturalWidth, im.naturalHeight]); URL.revokeObjectURL(u); }; im.onerror = () => res(null); im.src = u; });
    if (!dims) { msg.textContent = "That image couldn't be opened."; return; }
    let key = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "map";
    while (S.maps.some((m) => m.key === key)) key += "-2";
    const path = `${orgId}/maps/${key}-${Date.now()}.${file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg"}`;
    const up = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) { msg.textContent = "Couldn't upload: " + up.error.message; return; }
    const row = { org_id: orgId, key, title, image_path: path, width: dims[0], height: dims[1], source_note: el.querySelector("[data-mapnote]").value.trim() || null, sort: S.maps.length };
    const { error } = await supabase.from("land_maps").insert(row);
    if (error) { msg.textContent = "Couldn't save the map: " + error.message; await supabase.storage.from(bucket).remove([path]); return; }
    S.panel = ""; S.map = key; S.note = "Map added. Select a compartment and choose <b>Trace on this map</b> to outline it.";
    await load(); render(); toast("Aerial map added.");
  }
  async function addComp() {
    const name = el.querySelector("[data-cname]").value.trim(), msg = el.querySelector("[data-cmsg]");
    if (!name) { msg.textContent = "Give the compartment a name."; return; }
    if (S.comps.some((c) => c.name.toLowerCase() === name.toLowerCase())) { msg.textContent = "There is already a compartment with that name."; return; }
    const row = { org_id: orgId, name, portion: el.querySelector("[data-cportion]").value.trim() || null, kind: el.querySelector("[data-ckind]").value, est_ha: num(el.querySelector("[data-cha]").value), sort: S.comps.length };
    const { data, error } = await supabase.from("land_compartments").insert(row).select("*").single();
    if (error) { msg.textContent = "Couldn't add it: " + error.message; return; }
    S.comps.push(data); S.sel = data.id; S.panel = "";
    if (mapOf()) S.draw = { id: data.id, pts: [], add: false };
    render();
    if (S.draw) { const fr = el.querySelector(".tm-frame"); if (fr) fr.scrollIntoView({ block: "start", behavior: "instant" }); }
  }
  async function setScale() {
    const mp = mapOf();
    const cands = S.comps.filter((c) => c.measured_ha != null && c.rings?.[mp.key]?.length);
    if (!cands.length) { S.note = "To set the scale, a compartment needs both a <b>measured ha</b> (from a survey, SG diagram or GIS) and an outline on this map. Trace one, enter its measured ha, then try again."; render(); return; }
    const pick = cands.length === 1 ? cands[0] : cands.find((c) => window.confirm(`Use ${c.name} (${c.measured_ha} ha measured) to set this map's scale?`));
    if (!pick) return;
    const px = pick.rings[mp.key].reduce((s, r) => s + area(r), 0);
    if (!px) return;
    const scale = +pick.measured_ha / px;
    const { error } = await supabase.from("land_maps").update({ ha_per_px2: scale }).eq("id", mp.id);
    if (error) { toast("Couldn't set the scale: " + error.message, true); return; }
    mp.ha_per_px2 = scale; S.note = `Scale set from ${esc(pick.name)} (${pick.measured_ha} ha). Outlines on this map now give area estimates.`; render();
  }
  function svgPoint(e) {
    const svg = el.querySelector("[data-svg]"); if (!svg) return null;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    const mp = mapOf();
    return [Math.round(Math.max(0, Math.min(mp.width, q.x))), Math.round(Math.max(0, Math.min(mp.height, q.y)))];
  }
  async function finishDraw() {
    const c = S.comps.find((x) => x.id === S.draw.id), mp = mapOf();
    if (!c || S.draw.pts.length < 3) return;
    const rings = S.draw.add ? [...(c.rings?.[mp.key] || []), S.draw.pts] : [S.draw.pts];
    const pxArea = rings.reduce((s, r) => s + area(r), 0);
    const also = mp.ha_per_px2 && c.measured_ha == null && c.est_ha == null ? { est_ha: r1(pxArea * +mp.ha_per_px2) } : {};
    if (await saveRings(c, rings, also)) { S.draw = null; S.note = ""; toast(`Outline of ${c.name} saved${also.est_ha != null ? ` — about ${also.est_ha} ha` : ""}.`); render(); }
  }
  function csv() {
    const q = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
    const head = ["compartment", "portion", "type", "ha", "ha_basis", "species", "permit_number", "permit_type", "permit_status", "stage", "valid_to", "holder", "quantity", "gps_points"];
    const lines = [head.join(",")];
    for (const c of S.comps) {
      const h = haOf(c), ps = permitsOf(c.id), base = [c.name, c.portion, kindOf(c).label, h ? h.v : "", h ? h.basis : "", c.species];
      const gps = (c.gps_points || []).map((p) => p.join(" ")).join(" | ");
      if (!ps.length) lines.push([...base, "", "", "", "", "", "", "", gps].map(q).join(","));
      for (const p of ps) lines.push([...base, p.permit_number || p.application_ref, p.permit_type, p.status, p.workflow_stage, p.valid_to, p.applicant_name, p.quantity, gps].map(q).join(","));
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv" }));
    a.download = "timber-compartments.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  function onClick(e) {
    const t = e.target;
    if (S.draw && t.closest("[data-svg]")) { const p = svgPoint(e); if (p) { S.draw.pts.push(p); render(); } return; }
    const act = t.closest("[data-act]")?.dataset.act;
    if (act) {
      const c = S.comps.find((x) => x.id === S.sel);
      if (act === "csv") return csv();
      if (act === "add-map") { S.panel = "add-map"; return render(); }
      if (act === "add-comp") { S.panel = "add-comp"; return render(); }
      if (act === "panel-close") { S.panel = ""; return render(); }
      if (act === "add-map-go") return addMap();
      if (act === "add-comp-go") return addComp();
      if (act === "scale") return setScale();
      const showMap = () => { const fr = el.querySelector(".tm-frame"); if (fr) fr.scrollIntoView({ block: "start", behavior: "instant" }); };
      if (act === "draw" && c) { S.draw = { id: c.id, pts: [], add: false }; S.note = ""; render(); return showMap(); }
      if (act === "draw-add" && c) { S.draw = { id: c.id, pts: [], add: true }; render(); return showMap(); }
      if (act === "draw-undo" && S.draw) { S.draw.pts.pop(); return render(); }
      if (act === "draw-cancel") { S.draw = null; return render(); }
      if (act === "draw-done") return finishDraw();
      if (act === "draw-clear" && c) { if (window.confirm(`Remove the outline of ${c.name} from this map?`)) saveRings(c, []).then((ok) => ok && render()); return; }
      if (act === "new-permit" && c && onNewPermit) return onNewPermit(c);
      return;
    }
    if (S.draw) return;
    const pid = t.closest("[data-permit]")?.dataset.permit;
    if (pid && onOpenPermit) return onOpenPermit(pid);
    const id = t.closest("[data-id]")?.dataset.id;
    if (id) { S.sel = id; render(); return; }
    const mk = t.closest("[data-map]")?.dataset.map;
    if (mk) { S.map = mk; S.zoom = 1; S.draw = null; render(); return; }
    const z = t.closest("[data-z]")?.dataset.z;
    if (z) { S.zoom = z === "fit" ? 1 : Math.max(1, Math.min(4, S.zoom * (z === "in" ? 1.5 : 1 / 1.5))); render(); }
  }
  function onKey(e) { if (e.key === "Enter" && e.target.dataset?.id && !S.draw) { S.sel = e.target.dataset.id; render(); } }
  function onSubmit(e) { if (e.target.matches("[data-form]")) { e.preventDefault(); saveCompartment(e.target); } }
  el.addEventListener("click", onClick); el.addEventListener("keydown", onKey); el.addEventListener("submit", onSubmit);

  try { await load(); render(); }
  catch (err) { el.innerHTML = `<p class="tm-mute">Couldn't load the timber map: ${esc(err.message || err)}</p>`; }

  return {
    reload: async () => { await load(); render(); },
    unmount: () => { S.alive = false; el.removeEventListener("click", onClick); el.removeEventListener("keydown", onKey); el.removeEventListener("submit", onSubmit); el.innerHTML = ""; },
  };
}
