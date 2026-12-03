/* ============================================================================
 * CPA360 Back Office — Marketing → Social media.
 *
 *   Posts      one composer for every network: main text + per-network wording, link with tracking tags,
 *              image, target accounts, campaign / content / client links, preview with character limits.
 *              Draft → In review (Friday approval, §9.9) → Approved → Scheduled / Publish now → Published.
 *              Featuring a CPA needs its written consent + Committee approval (§16.5; also enforced by the DB).
 *   Accounts   every CPA360 social account. Facebook Page, Instagram, LinkedIn page and X can be connected
 *              (access token kept server-side by the social-publish function) and are posted to automatically;
 *              YouTube, TikTok, WhatsApp and Threads are posted by hand with a one-tap share kit.
 *   Analytics  followers and growth per account (read from the network or recorded by hand), results per post.
 *   Toolkit    saved hashtag sets and sign-offs, the brand kit, sizes and limits per network.
 * Everything renders inside the Marketing view; `c` carries the back office's state and helpers.
 * ==========================================================================*/
export const NETWORKS = {
  facebook: { short: "FB", label: "Facebook", limit: 63000, api: true, color: "#1877F2", share: (u, t) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u || "")}&quote=${encodeURIComponent(t)}` },
  instagram: { short: "IG", label: "Instagram", limit: 2200, api: true, color: "#C13584", needsImage: true, share: null },
  linkedin: { short: "in", label: "LinkedIn", limit: 3000, api: true, color: "#0A66C2", share: (u) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(u || "")}` },
  x: { short: "X", label: "X (Twitter)", limit: 280, api: true, color: "#111111", share: (u, t) => `https://x.com/intent/post?text=${encodeURIComponent(t)}` },
  whatsapp: { short: "WA", label: "WhatsApp (channel / status)", limit: 4000, api: false, color: "#25D366", share: (u, t) => `https://wa.me/?text=${encodeURIComponent(t)}` },
  youtube: { short: "YT", label: "YouTube", limit: 5000, api: false, color: "#FF0000", share: null },
  tiktok: { short: "TT", label: "TikTok", limit: 2200, api: false, color: "#010101", share: null },
  threads: { short: "@", label: "Threads", limit: 500, api: false, color: "#000000", share: (u, t) => `https://www.threads.net/intent/post?text=${encodeURIComponent(t)}` },
};
export const POST_STATUS = { draft: "Draft", review: "In review", approved: "Approved", scheduled: "Scheduled", publishing: "Publishing…", published: "Published", partly_published: "Partly published", failed: "Failed", archived: "Archived" };
const POST_TONE = { draft: "", review: "info", approved: "good", scheduled: "info", publishing: "info", published: "good", partly_published: "warning", failed: "critical", archived: "" };
const CONSENT = { not_needed: "Not needed", requested: "Requested", received: "Received (written)", refused: "Refused" };
const SITE = "https://cpa360sa-cyber.github.io/cpa360-platform/";
const SETUP = {
  facebook: "Meta Business Suite → the CPA360 Page → Settings → Page ID. Create a long-lived Page access token in a Meta app with pages_manage_posts and pages_read_engagement (Graph API Explorer → Get Page Access Token, then extend it).",
  instagram: "Instagram must be a Business or Creator account linked to the Facebook Page. Use the Instagram business account ID (Graph API: /{page-id}?fields=instagram_business_account) and a token with instagram_basic + instagram_content_publish. Instagram only accepts posts with an image.",
  linkedin: "The organisation ID is the number in the page's admin address (linkedin.com/company/12345678/admin). The token needs the w_organization_social scope from a LinkedIn app with the Community Management API.",
  x: "Create a project in the X developer portal and get an OAuth 2.0 user access token with tweet.read, tweet.write and users.read for the CPA360 account (a paid API tier may be needed to post).",
};

const tone = (s) => POST_TONE[s] || "";
const pchip = (c, s) => `<span class="badge ${tone(s)}">${c.esc(POST_STATUS[s] || s)}</span>`;
const fmtDT = (s) => (s ? new Date(s).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
const num = (n) => (n == null || n === "" ? "—" : Number(n).toLocaleString("en-ZA"));
const accLabel = (a) => `${NETWORKS[a.network]?.label || a.network} · ${a.name}`;
const consentOpen = (p) => p.needs_consent && !(p.consent_status === "received" && p.committee_approved);
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export function withUtm(link, network, campaign) {
  try {
    const u = new URL(link);
    if (!u.searchParams.has("utm_source")) u.searchParams.set("utm_source", network);
    if (!u.searchParams.has("utm_medium")) u.searchParams.set("utm_medium", "social");
    if (campaign && !u.searchParams.has("utm_campaign")) u.searchParams.set("utm_campaign", campaign);
    return u.toString();
  } catch { return link; }
}
const campSlug = (c, p) => { const k = p.campaign_id && c.byId(c.S.d.bo_campaigns, p.campaign_id); return k ? slug(k.code || k.name) : ""; };
/** The exact text a network gets (same rules as the social-publish function). */
export function textFor(p, network, campaign) {
  let t = String((p.variants || {})[network] || p.body || "").trim();
  if (p.link_url && network !== "instagram" && !t.includes(p.link_url)) t = `${t}\n\n${p.utm ? withUtm(p.link_url, network, campaign) : p.link_url}`.trim();
  return t;
}
const linkFor = (p, network, campaign) => (p.link_url ? (p.utm ? withUtm(p.link_url, network, campaign) : p.link_url) : "");
const snippets = (c) => (c.S.d.bo_settings.find((s) => s.key === "social_snippets")?.value || DEFAULT_SNIPPETS);
const DEFAULT_SNIPPETS = [
  { name: "Core hashtags", text: "#CPA360 #CommunalPropertyAssociations #LandReform #SouthAfrica" },
  { name: "Governance hashtags", text: "#Governance #AGM #CPAAct #Compliance" },
  { name: "Book an assessment", text: `Book a free CPA assessment: call or WhatsApp 079 552 4163, or visit ${SITE}contact.html` },
  { name: "Slogan", text: "CPA360 — Governance you can prove." },
];

/* ============================================================== the tab === */
export function socialView(c) {
  const sub = c.S.ui.socTab || "posts";
  const P = c.S.d.bo_social_posts, A = c.S.d.bo_social_accounts;
  const review = P.filter((p) => p.status === "review").length, attention = A.filter((a) => a.status === "needs_attention").length;
  const todo = P.filter((p) => p.status === "partly_published" && Object.values(p.results || {}).some((r) => r && r.status === "manual")).length;
  const tabs = [["posts", `Posts${review ? ` (${review} to approve)` : ""}`], ["accounts", `Accounts${attention ? ` (${attention} need attention)` : ""}`], ["analytics", "Analytics"], ["toolkit", "Toolkit"]];
  return `
  <div class="bo-toolbar">
    <div class="bo-seg" role="tablist" aria-label="Social media">${tabs.map(([k, l]) => `<button type="button" data-stab="${k}" class="${sub === k ? "on" : ""}" role="tab" aria-selected="${sub === k}">${c.esc(l)}</button>`).join("")}</div>
    <button class="btn primary bo-auto" type="button" data-snew>${c.svg("plus")}New post</button>
    ${sub === "accounts" ? c.addBtn("bo_social_accounts", "Add account") : ""}
    ${sub === "analytics" ? c.addBtn("bo_social_snapshots", "Record followers") : ""}
  </div>
  ${todo ? `<div class="msg warn bo-soc-note">${todo} post${todo > 1 ? "s are" : " is"} waiting to be posted by hand on WhatsApp, YouTube, TikTok or Threads — open it and use the share kit.</div>` : ""}
  ${{ posts: postsView, accounts: accountsView, analytics: analyticsView, toolkit: toolkitView }[sub](c)}`;
}

/* ---------- posts ---------- */
function postsView(c) {
  const P = c.S.d.bo_social_posts;
  if (!c.S.d.bo_social_accounts.length) return c.empty(`No social accounts yet. Start under <b>Accounts</b>: add each CPA360 page or profile (Facebook, Instagram, LinkedIn, X, WhatsApp, YouTube, TikTok, Threads), then write posts here.`);
  const cols = [["draft", "Draft"], ["review", "In review"], ["approved", "Approved"], ["scheduled", "Scheduled"], ["out", "Published / partly"], ["failed", "Failed"]];
  const inCol = (k) => P.filter((p) => (k === "out" ? ["published", "partly_published", "publishing"].includes(p.status) : p.status === k))
    .sort((a, b) => String(b.scheduled_at || b.published_at || b.created_at).localeCompare(String(a.scheduled_at || a.published_at || a.created_at)));
  return `<p class="bo-lead">Write once, choose the accounts, and adjust the wording per network if needed. Posts go to <b>In review</b> for the Friday approval (§9.9); approved posts can be scheduled or published straight away. Anything that features a CPA needs its written consent and Committee approval first (§16.5).</p>
  <div class="bo-board bo-board-6">${cols.map(([k, label]) => {
    const list = inCol(k);
    return `<section class="bo-col" aria-label="${label}"><header><span class="bo-dot bo-c-${k === "out" ? "published" : k}"></span>${label}<span class="bo-muted">${list.length}</span></header>
      <div class="bo-col-body">${list.slice(0, 40).map((p) => postCard(c, p)).join("") || `<div class="bo-col-empty">—</div>`}</div></section>`;
  }).join("")}</div>
  ${P.some((p) => p.status === "archived") ? `<p class="bo-muted bo-mt">${P.filter((p) => p.status === "archived").length} archived post(s) hidden.</p>` : ""}`;
}
function postCard(c, p) {
  const accs = (p.account_ids || []).map((id) => c.byId(c.S.d.bo_social_accounts, id)).filter(Boolean);
  const res = p.results || {};
  const when = p.status === "scheduled" ? `Goes out ${fmtDT(p.scheduled_at)}` : p.published_at ? `Out ${fmtDT(p.published_at)}` : p.scheduled_at ? `Planned ${fmtDT(p.scheduled_at)}` : "";
  return `<article class="bo-card" data-spost="${p.id}" tabindex="0" aria-label="${c.esc(p.title)}">
    <div class="bo-card-top">${accs.map((a) => `<span class="bo-net" style="--net:${NETWORKS[a.network]?.color || "#666"}" title="${c.esc(accLabel(a))}${res[a.id] ? " · " + res[a.id].status : ""}">${c.esc((NETWORKS[a.network]?.short || a.network))}${res[a.id]?.status === "published" ? "✓" : res[a.id]?.status === "failed" ? "!" : res[a.id]?.status === "manual" ? "…" : ""}</span>`).join("")}</div>
    <div class="bo-card-title">${c.esc(p.title)}</div>
    <div class="bo-card-meta">${c.esc(String(p.body || "").slice(0, 90))}${String(p.body || "").length > 90 ? "…" : ""}</div>
    ${p.needs_consent ? `<div class="bo-card-meta">${consentOpen(p) ? `<span class="badge warning">Consent ${c.esc((CONSENT[p.consent_status] || "").toLowerCase())}${p.committee_approved ? "" : " · Committee pending"}</span>` : `<span class="badge good">Consent ✓</span>`}</div>` : ""}
    <div class="bo-card-foot"><span class="bo-muted">${c.esc(when)}</span>${(p.media || []).length ? `<span class="bo-muted" title="Image attached">▣</span>` : ""}</div>
  </article>`;
}

/* ---------- accounts ---------- */
function accountsView(c) {
  const A = [...c.S.d.bo_social_accounts].sort((a, b) => (a.sort - b.sort) || a.network.localeCompare(b.network));
  const missing = Object.keys(NETWORKS).filter((n) => !A.some((a) => a.network === n));
  const mgr = c.isManager();
  const btn = (n, label, extra = "") => `<button type="button" class="bo-connect" data-soauth="${n}" style="--net:${NETWORKS[n].color}" ${mgr ? "" : "disabled title=\"Only a back-office manager can connect accounts\""}>${connIcon(n)}<span>${label}</span>${extra}</button>`;
  return `<section class="card bo-connect-card">
    <div><h2 class="bo-h2">Connect a social account</h2><p class="bo-muted">Sign in on the network's own page, choose the pages CPA360 may post to, and you're done — like HubSpot or HighLevel. Nothing is posted without your approval.</p></div>
    <div class="bo-connect-row">${btn("facebook", "Facebook &amp; Instagram", `<small>Pages + linked Instagram business accounts</small>`)}${btn("linkedin", "LinkedIn", `<small>Company pages you manage</small>`)}${btn("x", "X (Twitter)", `<small>Your X profile</small>`)}</div>
    <p class="bo-muted bo-mt-s">WhatsApp, YouTube, TikTok and Threads don't allow outside posting tools — add them below and post with the share kit.</p>
  </section>
  <p class="bo-lead">Every CPA360 page and profile in one place. <b>Facebook, Instagram, LinkedIn and X</b> can be connected so approved posts go out by themselves; the others are posted by hand with a ready-made share kit. Access tokens are stored on the server only — nobody can read them back.</p>
  ${A.length ? `<div class="table-wrap"><table>
    <thead><tr><th>Account</th><th>Connection</th><th>Followers</th><th>Last 30 days</th><th>Owner</th><th>Status</th><th></th></tr></thead>
    <tbody>${A.map((a) => {
      const g = growth(c, a.id, 30), n = NETWORKS[a.network] || {};
      const conn = n.api ? (a.token_set ? `<span class="badge good">Auto-posting</span>${a.token_expires_at ? `<div class="bo-sub">Token until ${c.fmtD(a.token_expires_at)}</div>` : ""}` : `<span class="badge">Not connected</span>`) : `<span class="badge">Posted by hand</span>`;
      return `<tr>
        <td><span class="bo-net" style="--net:${n.color || "#666"}">${c.esc((n.short || a.network))}</span> <b>${c.esc(a.name)}</b><div class="bo-sub">${c.esc(n.label || a.network)}${a.handle ? " · " + c.esc(a.handle) : ""}${a.url ? ` · <a href="${c.esc(a.url)}" target="_blank" rel="noopener">open</a>` : ""}</div>${a.last_error ? `<div class="bo-sub bo-err">${c.esc(a.last_error)}</div>` : ""}</td>
        <td>${conn}</td>
        <td>${num(a.followers)}${a.followers_at ? `<div class="bo-sub">${c.fmtD(a.followers_at)}</div>` : ""}</td>
        <td>${g == null ? "—" : `<span class="${g >= 0 ? "bo-up" : "bo-down"}">${g >= 0 ? "+" : ""}${num(g)}</span>`}</td>
        <td>${c.esc(c.teamName(a.owner_id) || "—")}</td>
        <td>${c.chip({ active: "Active", needs_attention: "Needs attention", paused: "Paused" }, a.status)}</td>
        <td class="bo-nowrap"><button class="btn" type="button" data-open="bo_social_accounts:${a.id}">Edit</button>
          ${n.api && c.isManager() ? `<button class="btn${a.token_set ? "" : " primary"}" type="button" data-soauth="${a.network}:${a.id}" title="Sign in on ${c.esc(n.label)} and connect this account">${a.token_set ? "Sign in again" : "Connect"}</button>
            <button class="btn ghost" type="button" data-sconnect="${a.id}" title="Paste an access token instead">Use a token</button>` : ""}
          ${a.token_set ? `<button class="btn" type="button" data-sfeed="${a.id}" title="Latest posts, straight from ${c.esc(n.label)}">Live feed</button><button class="btn" type="button" data-srefresh="${a.id}" title="Read the follower count from ${c.esc(n.label)}">Refresh</button>` : ""}</td></tr>`;
    }).join("")}</tbody></table></div>` : c.empty("No accounts yet.")}
  ${missing.length ? `<section class="card bo-mt">${c.sectionHead("Not added yet")}<div class="bo-row bo-wrap">${missing.map((n) => c.addBtn("bo_social_accounts", NETWORKS[n].label, { network: n })).join("")}</div>
    <p class="bo-muted bo-mt">Add only the accounts CPA360 actually runs. Claim the same handle everywhere if you can (for example <b>@cpa360sa</b>).</p></section>` : ""}`;
}
function growth(c, accountId, days) {
  const S = c.S.d.bo_social_snapshots.filter((s) => s.account_id === accountId).sort((a, b) => a.on_date.localeCompare(b.on_date));
  if (S.length < 2) return null;
  const since = new Date(); since.setDate(since.getDate() - days);
  const iso = since.toISOString().slice(0, 10);
  const base = [...S].reverse().find((s) => s.on_date <= iso) || S[0];
  return S[S.length - 1].followers - base.followers;
}

/* ---------- analytics ---------- */
function analyticsView(c) {
  const A = c.S.d.bo_social_accounts, P = c.S.d.bo_social_posts;
  const since = new Date(); since.setDate(since.getDate() - 30);
  const out30 = P.filter((p) => p.published_at && new Date(p.published_at) >= since);
  const totalF = A.reduce((s, a) => s + (Number(a.followers) || 0), 0);
  const g30 = A.reduce((s, a) => s + (growth(c, a.id, 30) || 0), 0);
  const sumM = (p, k) => Object.values(p.metrics || {}).reduce((s, m) => s + (Number(m?.[k]) || 0), 0);
  const eng = (p) => sumM(p, "reactions") + sumM(p, "comments") + sumM(p, "shares");
  const byNet = {};
  P.filter((p) => p.published_at || p.status === "partly_published").forEach((p) => (p.account_ids || []).forEach((id) => {
    const a = c.byId(A, id); if (!a) return; const r = (p.results || {})[id]; if (!r || r.status !== "published") return;
    const m = (p.metrics || {})[id] || {}; const o = (byNet[a.network] ||= { posts: 0, reach: 0, eng: 0, clicks: 0 });
    o.posts++; o.reach += Number(m.reach) || 0; o.eng += (Number(m.reactions) || 0) + (Number(m.comments) || 0) + (Number(m.shares) || 0); o.clicks += Number(m.clicks) || 0;
  }));
  const top = P.filter((p) => p.published_at).sort((a, b) => eng(b) - eng(a)).slice(0, 8);
  const leads = c.S.platform.leads.filter((l) => /social|facebook|instagram|linkedin|x\b|whatsapp|tiktok|youtube|threads/i.test(String(l.source || "")));
  return `
  <div class="tiles">
    ${c.tile("Accounts", A.length, `${A.filter((a) => a.token_set).length} posting automatically`)}
    ${c.tile("Followers", num(totalF), g30 ? `${g30 >= 0 ? "+" : ""}${num(g30)} in 30 days` : "Record counts to see growth")}
    ${c.tile("Posts out, 30 days", out30.length, `${P.filter((p) => p.status === "scheduled").length} scheduled`)}
    ${c.tile("Engagement, 30 days", num(out30.reduce((s, p) => s + eng(p), 0)), "Reactions + comments + shares")}
    ${c.tile("Website leads from social", leads.length, "Tagged by the tracking links")}
  </div>
  <div class="bo-grid2">
    <section class="card">${c.sectionHead("Followers by account")}
      ${A.length ? `<ul class="bo-hbars">${[...A].sort((a, b) => (b.followers || 0) - (a.followers || 0)).map((a) => `<li><span class="bo-hb-l" title="${c.esc(accLabel(a))}">${c.esc(accLabel(a))}</span><span class="bo-hb-t"><span style="width:${totalF ? ((a.followers || 0) / Math.max(...A.map((x) => x.followers || 0), 1)) * 100 : 0}%"></span></span><b>${num(a.followers)}</b></li>`).join("")}</ul>` : c.empty("No accounts yet.")}
      <p class="bo-muted bo-mt">Connected accounts update with <b>Refresh</b>; for the others use <b>Record followers</b> once a month.</p></section>
    <section class="card">${c.sectionHead("Results by network")}
      ${Object.keys(byNet).length ? `<div class="table-wrap bo-flat"><table><thead><tr><th>Network</th><th>Posts</th><th>Reach</th><th>Engagement</th><th>Clicks</th></tr></thead><tbody>${Object.entries(byNet).map(([n, o]) => `<tr><td>${c.esc(NETWORKS[n]?.label || n)}</td><td>${o.posts}</td><td>${num(o.reach)}</td><td>${num(o.eng)}</td><td>${num(o.clicks)}</td></tr>`).join("")}</tbody></table></div>` : c.empty("No published posts yet.")}
      <p class="bo-muted bo-mt">Open a published post to record its reach, reactions, comments, shares and clicks per account.</p></section>
  </div>
  <section class="card bo-mt">${c.sectionHead("Top posts")}
    ${top.length ? `<ul class="bo-list">${top.map((p) => `<li class="bo-click" data-spost="${p.id}"><span class="bo-grow">${c.esc(p.title)}</span><span class="bo-muted">${fmtDT(p.published_at)}</span><b>${num(eng(p))}</b><span class="bo-muted">engagement</span></li>`).join("")}</ul>` : c.empty("Nothing published yet.")}</section>`;
}

/* ---------- toolkit ---------- */
function toolkitView(c) {
  const sn = snippets(c);
  const kit = [["Share image (1200 × 630)", "assets/site/share-1200x630.png"], ["Logo with descriptor (SVG)", "assets/site/logo-descriptor.svg"], ["Logo, light on dark (SVG)", "assets/site/logo-descriptor-reverse.svg"], ["Mark only (SVG)", "assets/site/mark.svg"], ["App icon 512 × 512 (PNG)", "assets/site/icons/android-chrome-512x512.png"]];
  return `<div class="bo-grid2">
    <section class="card">${c.sectionHead("Saved snippets", c.isManager() ? `<button class="btn" type="button" data-ssnip>Edit snippets</button>` : "")}
      <p class="bo-muted">Insert these into any post from the composer.</p>
      <ul class="bo-list">${sn.map((s) => `<li><b>${c.esc(s.name)}</b><span class="bo-grow bo-muted">${c.esc(s.text)}</span></li>`).join("")}</ul></section>
    <section class="card">${c.sectionHead("Brand kit")}
      <ul class="bo-list">${kit.map(([l, p]) => `<li><span class="bo-grow">${c.esc(l)}</span><a class="linkbtn" href="./${p}" download>Download</a></li>`).join("")}</ul>
      <p class="bo-muted bo-mt">Navy #1F3864 · Green #4A7C3F · Gold #B8892B · Ivory #F7F5EF. Headlines in Young Serif, text in Inter. The mark is still a draft until the Management Committee approves it.</p></section>
    <section class="card">${c.sectionHead("Sizes and limits")}
      <div class="table-wrap bo-flat"><table><thead><tr><th>Network</th><th>Text limit</th><th>Best image</th><th>Posting</th></tr></thead><tbody>
        ${Object.entries(NETWORKS).map(([k, n]) => `<tr><td>${c.esc(n.label)}</td><td>${num(n.limit)}</td><td>${{ facebook: "1200 × 630 or 1080 × 1080", instagram: "1080 × 1350 (4:5), image required", linkedin: "1200 × 627", x: "1600 × 900", whatsapp: "1080 × 1920 for status", youtube: "1280 × 720 thumbnail", tiktok: "1080 × 1920 video", threads: "1080 × 1350" }[k]}</td><td>${n.api ? "Automatic when connected" : "By hand (share kit)"}</td></tr>`).join("")}
      </tbody></table></div></section>
    <section class="card bo-rules">${c.sectionHead("Before you post")}
      <ul><li><b>Consent</b> — no CPA names, photos, member data or results without the CPA's written consent and a Committee-approved message (§16.5).</li>
        <li><b>No compliance claims</b> about any CPA, and no funding promises.</li>
        <li><b>Prices</b> only from the Committee-approved list (§16.3).</li>
        <li><b>Links</b> carry tracking tags automatically, so website enquiries show which network they came from.</li>
        <li><b>Replies</b> — answer comments and messages within one working day; move CPA enquiries to the pipeline.</li></ul></section>
  </div>`;
}

/* ============================================================== composer === */
export function openComposer(c, postId, preset = {}) {
  const S = c.S, A = S.d.bo_social_accounts.filter((a) => a.status !== "paused");
  const p = postId ? structuredClone(c.byId(S.d.bo_social_posts, postId)) : { title: "", body: "", variants: {}, link_url: SITE, utm: true, media: [], account_ids: A.map((a) => a.id), status: "draft", needs_consent: false, consent_status: "not_needed", committee_approved: false, owner_id: c.myTeamId(), results: {}, metrics: {}, ...preset };
  if (!p) return;
  const host = c.root.querySelector("#drawer-host");
  const locked = ["publishing", "published"].includes(p.status);
  const campOpts = c.campOpts(), clients = Object.fromEntries(S.d.bo_clients.map((x) => [x.id, x.name]));
  const contents = Object.fromEntries(S.d.bo_content.filter((x) => x.status !== "archived").map((x) => [x.id, x.title.slice(0, 70)]));
  const toLocal = (iso) => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  host.innerHTML = `<div class="bo-scrim" data-close></div>
  <aside class="bo-drawer bo-drawer-wide" role="dialog" aria-modal="true" aria-labelledby="sc-h">
    <header><div><span class="eyebrow">${postId ? "Social post" : "New social post"} · ${c.esc(POST_STATUS[p.status])}</span><h2 id="sc-h">${c.esc(p.title || "Untitled post")}</h2></div>
      <button class="bo-icon" type="button" data-close aria-label="Close">${c.svg("x")}</button></header>
    <form id="sc-form" novalidate>
      <div class="bo-form-grid">
        <div class="field bo-wide"><label for="sc-title">Internal title *</label><input id="sc-title" name="title" value="${c.esc(p.title)}" required ${locked ? "disabled" : ""} placeholder="e.g. AGM season tips — week 1"></div>
        <div class="field bo-wide"><label for="sc-body">Post text</label><textarea id="sc-body" name="body" rows="6" ${locked ? "disabled" : ""}>${c.esc(p.body)}</textarea>
          <div class="bo-row bo-wrap bo-snips">${snippets(c).map((s, i) => `<button type="button" class="linkbtn" data-snip="${i}" ${locked ? "disabled" : ""}>+ ${c.esc(s.name)}</button>`).join("")}</div></div>
        <div class="field bo-wide"><label>Post to</label><div class="bo-checks">${A.length ? A.map((a) => `<label class="bo-check"><input type="checkbox" name="acc" value="${a.id}" ${(p.account_ids || []).includes(a.id) ? "checked" : ""} ${locked ? "disabled" : ""}><span class="bo-net" style="--net:${NETWORKS[a.network]?.color}">${c.esc((NETWORKS[a.network]?.short || ""))}</span>${c.esc(a.name)}<span class="bo-muted">${NETWORKS[a.network]?.api ? (a.token_set ? "auto" : "not connected") : "by hand"}</span></label>`).join("") : `<span class="bo-muted">Add accounts first (Accounts tab).</span>`}</div></div>
        <div class="field bo-wide"><label for="sc-link">Link (optional)</label><input id="sc-link" name="link_url" type="url" value="${c.esc(p.link_url || "")}" ${locked ? "disabled" : ""}>
          <label class="bo-check bo-mt-s"><input type="checkbox" name="utm" ${p.utm ? "checked" : ""} ${locked ? "disabled" : ""}> Add tracking tags per network (utm_source, utm_medium, utm_campaign)</label></div>
        <div class="field bo-wide"><label>Image</label><div id="sc-media" class="bo-media"></div>
          ${locked ? "" : `<input id="sc-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif"><span class="bo-muted">JPG, PNG, WebP or GIF, up to 8 MB. Instagram needs an image.</span>`}</div>
        <div class="field"><label for="sc-camp">Campaign</label><select id="sc-camp" name="campaign_id" ${locked ? "disabled" : ""}>${c.opts(campOpts, p.campaign_id)}</select></div>
        <div class="field"><label for="sc-content">From content item</label><select id="sc-content" name="content_id" ${locked ? "disabled" : ""}>${c.opts(contents, p.content_id)}</select></div>
        <div class="field"><label for="sc-client">Features a CPA / client</label><select id="sc-client" name="client_id" ${locked ? "disabled" : ""}>${c.opts(clients, p.client_id)}</select></div>
        <div class="field"><label for="sc-when">Publish at (your time)</label><input id="sc-when" name="scheduled_at" type="datetime-local" value="${toLocal(p.scheduled_at)}" ${locked ? "disabled" : ""}></div>
        <div class="field"><label for="sc-consent">CPA consent</label><select id="sc-consent" name="consent_status" ${locked ? "disabled" : ""}>${c.opts(CONSENT, p.consent_status, null)}</select></div>
        <div class="field"><label for="sc-cttee">Committee approved the message</label><select id="sc-cttee" name="committee_approved" ${locked ? "disabled" : ""}>${c.opts({ false: "No", true: "Yes" }, String(!!p.committee_approved), null)}</select></div>
        <div class="field"><label for="sc-owner">Owner</label><select id="sc-owner" name="owner_id" ${locked ? "disabled" : ""}>${c.opts(c.teamOpts(), p.owner_id)}</select></div>
        <div class="field bo-wide"><label for="sc-notes">Notes</label><textarea id="sc-notes" name="notes" rows="2">${c.esc(p.notes || "")}</textarea></div>
      </div>
      <div id="sc-variants"></div>
      <h3 class="bo-h3">Preview</h3><div id="sc-preview" class="bo-previews"></div>
      <div id="dr-msg"></div>
      <div class="bo-row bo-wrap bo-form-actions" id="sc-actions"></div>
    </form>
    <div id="sc-after"></div>
  </aside>`;
  const f = host.querySelector("#sc-form");
  const q = (s) => host.querySelector(s);
  const close = () => { host.innerHTML = ""; };
  host.querySelectorAll("[data-close]").forEach((b) => (b.onclick = close));
  host.querySelector(".bo-drawer").addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  const chosen = () => [...f.querySelectorAll('input[name="acc"]:checked')].map((i) => i.value);
  const read = () => {
    const v = (n) => { const el = f.elements[n]; return el ? el.value : ""; };
    const variants = {};
    host.querySelectorAll("[data-variant]").forEach((t) => { if (t.value.trim()) variants[t.dataset.variant] = t.value; });
    const when = v("scheduled_at");
    return { title: v("title").trim(), body: v("body"), variants, link_url: v("link_url").trim() || null, utm: !!f.elements.utm?.checked, media: p.media || [],
      account_ids: chosen(), campaign_id: v("campaign_id") || null, content_id: v("content_id") || null, client_id: v("client_id") || null,
      scheduled_at: when ? new Date(when).toISOString() : null, consent_status: v("consent_status") || "not_needed", committee_approved: v("committee_approved") === "true",
      owner_id: v("owner_id") || null, notes: v("notes") || null };
  };
  const nets = () => [...new Set(chosen().map((id) => c.byId(A, id)?.network).filter(Boolean))];
  function paintVariants() {
    const cur = { ...(p.variants || {}) };
    host.querySelectorAll("[data-variant]").forEach((t) => (cur[t.dataset.variant] = t.value));
    q("#sc-variants").innerHTML = nets().length ? `<details class="bo-variants"${Object.values(cur).some((x) => x && x.trim()) ? " open" : ""}><summary>Different wording per network (optional)</summary>
      ${nets().map((n) => `<div class="field"><label for="v-${n}">${c.esc(NETWORKS[n].label)} — leave empty to use the main text</label><textarea id="v-${n}" data-variant="${n}" rows="3" ${locked ? "disabled" : ""}>${c.esc(cur[n] || "")}</textarea></div>`).join("")}</details>` : "";
    host.querySelectorAll("[data-variant]").forEach((t) => (t.oninput = paintPreview));
  }
  function paintMedia() {
    q("#sc-media").innerHTML = (p.media || []).map((m, i) => `<figure><img src="${c.esc(m.url)}" alt=""><figcaption>${c.esc(m.name || "")}${locked ? "" : ` <button type="button" class="linkbtn" data-mdel="${i}">Remove</button>`}</figcaption></figure>`).join("") || `<span class="bo-muted">No image.</span>`;
    host.querySelectorAll("[data-mdel]").forEach((b) => (b.onclick = () => { p.media.splice(+b.dataset.mdel, 1); paintMedia(); paintPreview(); }));
  }
  function paintPreview() {
    const r = { ...p, ...read() }, camp = campSlug(c, r);
    q("#sc-preview").innerHTML = nets().map((n) => {
      const t = textFor(r, n, camp), over = t.length > NETWORKS[n].limit, img = (r.media || [])[0];
      const warn = over ? `Too long by ${t.length - NETWORKS[n].limit}` : n === "instagram" && !img ? "Needs an image" : "";
      return `<div class="bo-preview"><div class="bo-pv-head"><span class="bo-net" style="--net:${NETWORKS[n].color}">${c.esc(NETWORKS[n].short)}</span><b>${c.esc(NETWORKS[n].label)}</b><span class="${over ? "bo-err" : "bo-muted"}">${t.length}/${NETWORKS[n].limit}</span></div>
        ${img ? `<img src="${c.esc(img.url)}" alt="">` : ""}<p>${c.esc(t).replace(/\n/g, "<br>") || '<span class="bo-muted">No text yet.</span>'}</p>${warn ? `<div class="badge critical">${c.esc(warn)}</div>` : ""}</div>`;
    }).join("") || `<p class="bo-muted">Choose at least one account.</p>`;
  }
  function paintActions() {
    const mgr = c.isManager(), s = p.status, id = p.id;
    const B = (k, label, cls = "") => `<button class="btn ${cls}" type="button" data-sact="${k}">${label}</button>`;
    const acts = [];
    if (!locked) acts.push(B("save", id ? "Save" : "Save draft", "primary bo-auto"));
    if (["draft", "failed"].includes(s)) acts.push(B("review", "Send for approval"));
    if (["draft", "review"].includes(s) && mgr) acts.push(B("approve", "Approve"));
    if (["approved"].includes(s)) acts.push(B("schedule", "Schedule"), B("now", "Publish now", "primary"));
    if (s === "scheduled") acts.push(B("now", "Publish now"), B("unschedule", "Unschedule"));
    if (["partly_published", "failed"].includes(s)) acts.push(B("retry", "Retry failed accounts"));
    if (["approved", "scheduled", "review"].includes(s)) acts.push(B("back", "Back to draft"));
    if (id && s !== "archived") acts.push(B("archive", "Archive"));
    if (id && mgr) acts.push(`<button class="btn ghost bo-danger" type="button" data-sact="delete">Delete</button>`);
    q("#sc-actions").innerHTML = acts.join("");
    host.querySelectorAll("[data-sact]").forEach((b) => (b.onclick = () => act(b.dataset.sact, b)));
  }
  function paintAfter() {
    if (!p.id || !["published", "partly_published", "failed"].includes(p.status)) { q("#sc-after").innerHTML = ""; return; }
    const accs = (p.account_ids || []).map((id) => c.byId(S.d.bo_social_accounts, id)).filter(Boolean), camp = campSlug(c, p);
    q("#sc-after").innerHTML = `<h3 class="bo-h3">Per account</h3><div class="table-wrap bo-flat"><table><thead><tr><th>Account</th><th>Result</th><th>Reach</th><th>Reactions</th><th>Comments</th><th>Shares</th><th>Clicks</th></tr></thead><tbody>
      ${accs.map((a) => {
        const r = (p.results || {})[a.id] || {}, m = (p.metrics || {})[a.id] || {}, n = NETWORKS[a.network] || {}, t = textFor(p, a.network, camp);
        const kit = r.status === "manual" ? `<div class="bo-kit"><button type="button" class="btn" data-copy="${a.id}">Copy text</button>${(p.media || [])[0] ? `<a class="btn" href="${c.esc(p.media[0].url)}" download target="_blank" rel="noopener">Image</a>` : ""}${n.share ? `<a class="btn" target="_blank" rel="noopener" href="${c.esc(n.share(linkFor(p, a.network, camp), t))}">Open ${c.esc(n.label)}</a>` : ""}<button type="button" class="btn primary" data-posted="${a.id}">Mark posted</button></div>` : "";
        const res = r.status === "published" ? `<span class="badge good">Published</span>${r.url ? ` <a href="${c.esc(r.url)}" target="_blank" rel="noopener">view</a>` : ""}` : r.status === "failed" ? `<span class="badge critical" title="${c.esc(r.error || "")}">Failed</span><div class="bo-sub bo-err">${c.esc(r.error || "")}</div>` : r.status === "manual" ? `<span class="badge warning">Post by hand</span>` : "—";
        const inp = (k) => `<input class="bo-metric" type="number" min="0" data-m="${a.id}:${k}" value="${c.esc(m[k] ?? "")}" aria-label="${k}">`;
        return `<tr><td>${c.esc(accLabel(a))}</td><td>${res}${kit}</td><td>${inp("reach")}</td><td>${inp("reactions")}</td><td>${inp("comments")}</td><td>${inp("shares")}</td><td>${inp("clicks")}</td></tr>`;
      }).join("")}</tbody></table></div><div class="bo-row bo-mt"><button class="btn" type="button" data-smetrics>Save results</button><span class="bo-muted">Copy the numbers from each network's insights a week after posting.</span></div>`;
    host.querySelectorAll("[data-copy]").forEach((b) => (b.onclick = async () => { const a = c.byId(A.concat(S.d.bo_social_accounts), b.dataset.copy); try { await navigator.clipboard.writeText(textFor(p, a.network, camp)); b.textContent = "Copied ✓"; } catch { c.toast("Select and copy the text from the preview.", ""); } }));
    host.querySelectorAll("[data-posted]").forEach((b) => (b.onclick = async () => {
      const url = prompt("Paste the link to the post (optional):", "") ?? null; if (url === null) return;
      const results = { ...(p.results || {}), [b.dataset.posted]: { status: "published", url: url.trim() || null, at: new Date().toISOString(), by_hand: true } };
      const left = Object.values(results).some((r) => r && ["manual", "failed"].includes(r.status));
      await persist({ results, status: left ? "partly_published" : "published", published_at: p.published_at || new Date().toISOString() }, "Marked as posted.");
    }));
    const sm = host.querySelector("[data-smetrics]");
    if (sm) sm.onclick = async () => {
      const metrics = structuredClone(p.metrics || {});
      host.querySelectorAll("[data-m]").forEach((i) => { const [id, k] = i.dataset.m.split(":"); (metrics[id] ||= {}); if (i.value === "") delete metrics[id][k]; else metrics[id][k] = Math.max(0, Number(i.value) || 0); });
      await persist({ metrics }, "Results saved.");
    };
  }
  function msg(t, err = true) { q("#dr-msg").innerHTML = t ? `<div class="msg ${err ? "err" : "ok"}">${c.esc(t)}</div>` : ""; }
  async function persist(patch, ok) {
    try {
      if (p.id) { const r = await c.db.update("bo_social_posts", p.id, patch); Object.assign(p, r); c.S.d.bo_social_posts = c.S.d.bo_social_posts.map((x) => (x.id === p.id ? r : x)); }
      else { const r = await c.db.insert("bo_social_posts", { ...p, ...patch }); Object.assign(p, r); c.S.d.bo_social_posts = [...c.S.d.bo_social_posts, r]; }
      c.render(); openComposer(c, p.id); if (ok) c.toast(ok, ""); return true;
    } catch (e) { msg(e.message); return false; }
  }
  async function act(k, btn) {
    if (k === "delete") { if (!confirm("Delete this post? This can't be undone.")) return; try { await c.db.remove("bo_social_posts", p.id); c.S.d.bo_social_posts = c.S.d.bo_social_posts.filter((x) => x.id !== p.id); close(); c.render(); } catch (e) { msg(e.message); } return; }
    const base = locked ? {} : read();
    if (!locked && !base.title) { msg("Give the post an internal title."); f.elements.title.focus(); return; }
    if (!locked) {
      base.needs_consent = !!base.client_id || (p.needs_consent && base.consent_status !== "not_needed");
      if (base.needs_consent && base.consent_status === "not_needed") base.consent_status = "requested";
    }
    const r = { ...p, ...base };
    const gate = () => r.needs_consent && !(r.consent_status === "received" && r.committee_approved) ? "This post features a CPA. It can't be scheduled or published until the CPA's written consent is received and the Committee has approved the message (§16.5)." : "";
    const ready = () => {
      if (!r.account_ids.length) return "Choose at least one account.";
      if (!String(r.body || "").trim() && !Object.values(r.variants || {}).some((v) => v.trim())) return "Write the post text.";
      for (const id of r.account_ids) { const a = c.byId(S.d.bo_social_accounts, id); if (!a) continue; const t = textFor(r, a.network, campSlug(c, r));
        if (t.length > NETWORKS[a.network].limit) return `Too long for ${NETWORKS[a.network].label} (${t.length}/${NETWORKS[a.network].limit}) — shorten it or write a ${NETWORKS[a.network].label} version.`;
        if (a.network === "instagram" && !(r.media || []).length) return "Instagram needs an image."; }
      return "";
    };
    let patch = { ...base };
    if (k === "save") return persist(patch, "Saved.");
    if (k === "review") { const w = ready(); if (w) return msg(w); return persist({ ...patch, status: "review" }, "Sent for approval."); }
    if (k === "approve") { const w = ready(); if (w) return msg(w); return persist({ ...patch, status: "approved", approved_by: c.myTeamId() }, "Approved."); }
    if (k === "back") return persist({ ...patch, status: "draft" }, "Back to draft.");
    if (k === "archive") return persist({ status: "archived" }, "Archived.");
    if (k === "unschedule") return persist({ status: "approved" }, "Unscheduled.");
    if (k === "schedule") {
      const w = gate() || ready(); if (w) return msg(w);
      if (!r.scheduled_at || new Date(r.scheduled_at) < new Date(Date.now() + 60000)) return msg("Choose a publish time at least a minute from now.");
      return persist({ ...patch, status: "scheduled" }, `Scheduled for ${fmtDT(r.scheduled_at)}.`);
    }
    if (k === "now" || k === "retry") {
      const w = gate() || (k === "now" ? ready() : ""); if (w) return msg(w);
      btn.disabled = true; msg("Publishing…", false);
      if (k === "now" && !(await persist({ ...patch, status: p.status === "scheduled" ? "scheduled" : "approved" }))) return;
      const out = await c.publish(p.id);
      if (out.error) { msg(out.error); btn.disabled = false; return; }
      const fresh = await c.db.list("bo_social_posts").catch(() => null);
      if (fresh) c.S.d.bo_social_posts = fresh;
      c.render(); openComposer(c, p.id);
      c.toast(out.status === "published" ? "Published to every account." : out.status === "partly_published" ? "Published — some accounts still need posting by hand (see the share kit)." : "Publishing failed — see the reasons per account.", "");
    }
  }
  // media upload
  const file = q("#sc-file");
  if (file) file.onchange = async () => {
    const fl = file.files[0]; file.value = ""; if (!fl) return;
    if (fl.size > 8 * 1024 * 1024) return msg("That image is bigger than 8 MB.");
    msg("Uploading…", false);
    try { const m = await c.uploadMedia(fl); (p.media ||= []).splice(0, p.media.length, m); paintMedia(); paintPreview(); msg(""); }
    catch (e) { msg("Couldn't upload: " + e.message); }
  };
  host.querySelectorAll("[data-snip]").forEach((b) => (b.onclick = () => { const s = snippets(c)[+b.dataset.snip]; const t = f.elements.body; t.value = (t.value.trim() ? t.value.trimEnd() + "\n\n" : "") + s.text; paintPreview(); }));
  f.querySelectorAll("input,textarea,select").forEach((el) => el.addEventListener("input", () => { if (el.name === "acc") paintVariants(); paintPreview(); }));
  f.querySelectorAll('input[name="acc"]').forEach((el) => el.addEventListener("change", () => { paintVariants(); paintPreview(); }));
  f.onsubmit = (e) => { e.preventDefault(); act("save"); };
  paintVariants(); paintMedia(); paintPreview(); paintActions(); paintAfter();
  f.elements.title?.focus();
}

/* ============================================================== connect an account === */
export function openConnect(c, accountId) {
  const a = c.byId(c.S.d.bo_social_accounts, accountId); if (!a) return;
  const n = NETWORKS[a.network];
  const host = c.root.querySelector("#drawer-host");
  host.innerHTML = `<div class="bo-scrim" data-close></div>
  <aside class="bo-drawer" role="dialog" aria-modal="true" aria-labelledby="cn-h">
    <header><div><span class="eyebrow">Connect for automatic posting</span><h2 id="cn-h">${c.esc(accLabel(a))}</h2></div><button class="bo-icon" type="button" data-close aria-label="Close">${c.svg("x")}</button></header>
    <form id="cn-form" novalidate>
      <p class="bo-muted"><b>Easier:</b> close this and press <b>Connect</b> to sign in on ${c.esc(n.label)} instead. Use a token only if you already have one.</p>
      <p class="bo-muted">${c.esc(SETUP[a.network] || "")}</p>
      <div class="bo-form-grid">
        ${a.network !== "x" ? `<div class="field bo-wide"><label for="cn-ext">${{ facebook: "Facebook Page ID", instagram: "Instagram business account ID", linkedin: "LinkedIn organisation ID" }[a.network]} *</label><input id="cn-ext" value="${c.esc(a.external_id || "")}" autocomplete="off" required></div>` : ""}
        <div class="field bo-wide"><label for="cn-tok">Access token *</label><textarea id="cn-tok" rows="3" autocomplete="off" spellcheck="false" placeholder="Paste the token — it is checked with ${c.esc(n.label)} and stored on the server only"></textarea></div>
        <div class="field"><label for="cn-exp">Token expires (if known)</label><input id="cn-exp" type="date"></div>
      </div>
      <div id="dr-msg"></div>
      <div class="bo-row bo-form-actions"><button class="btn primary bo-auto" type="submit">Check and connect</button><button class="btn" type="button" data-close>Cancel</button>
        ${a.token_set ? `<button class="btn ghost bo-danger" type="button" id="cn-off">Disconnect</button>` : ""}</div>
    </form></aside>`;
  const q = (s) => host.querySelector(s), close = () => (host.innerHTML = "");
  host.querySelectorAll("[data-close]").forEach((b) => (b.onclick = close));
  const msg = (t, err = true) => (q("#dr-msg").innerHTML = t ? `<div class="msg ${err ? "err" : "ok"}">${c.esc(t)}</div>` : "");
  q("#cn-form").onsubmit = async (e) => {
    e.preventDefault();
    const token = q("#cn-tok").value.trim(), ext = q("#cn-ext") ? q("#cn-ext").value.trim() : "";
    if (!token || (q("#cn-ext") && !ext)) return msg("Fill in the ID and the access token.");
    const b = q('[type="submit"]'); b.disabled = true; msg("Checking with " + n.label + "…", false);
    const out = await c.fn({ action: "set_token", account_id: a.id, token, external_id: ext, expires_at: q("#cn-exp").value || null });
    if (out.error) { msg(out.error); b.disabled = false; return; }
    await c.reload(["bo_social_accounts", "bo_social_snapshots"]);
    close(); c.render(); c.toast(`Connected${out.name ? " as " + out.name : ""}${out.followers != null ? ` · ${num(out.followers)} followers` : ""}.`, "");
  };
  const off = q("#cn-off");
  if (off) off.onclick = async () => {
    if (!confirm("Disconnect this account? Posts to it will have to be made by hand until it is connected again.")) return;
    const out = await c.fn({ action: "clear_token", account_id: a.id });
    if (out.error) return msg(out.error);
    await c.reload(["bo_social_accounts"]); close(); c.render();
  };
}

/* ============================================================== "Sign in with …" === */
const ICON_PATHS = {
  facebook: "M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8a1 1 0 0 1 1-1z",
  linkedin: "M4 9h4v11H4zM6 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM10 9h4v1.6c.6-1 1.9-1.9 3.6-1.9 3 0 3.4 2 3.4 4.6V20h-4v-5.6c0-1.3 0-3-1.8-3s-2.2 1.4-2.2 2.9V20h-4z",
  x: "M4 4l16 16M20 4L4 20",
  instagram: "M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zm5 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm5.5-1.5h.01",
};
const connIcon = (n) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="${n === "x" || n === "instagram" ? "none" : "currentColor"}" stroke="${n === "x" || n === "instagram" ? "currentColor" : "none"}" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="${ICON_PATHS[n] || ""}"/></svg>`;
const NET_NAME = { facebook: "Facebook", instagram: "Facebook", linkedin: "LinkedIn", x: "X" };
const callbackUrl = () => new URL("social-callback.html", location.href.replace(/[#?].*$/, "")).href;

export async function startOAuth(c, network, accountId) {
  if (!c.isManager()) return c.toast("Only a back-office manager can connect accounts.", "Not allowed — ");
  if (network === "instagram") network = "facebook";                       // Instagram business accounts come through Facebook
  if (c.DEMO) return openPicker(c, { state: "demo", network, account_id: accountId || null, candidates: demoCandidates(c, network) });
  // open the pop-up straight away (inside the click), so the browser doesn't block it
  const pop = window.open("", "cpa360-social-signin", "popup,width=620,height=760");
  if (pop) { try { pop.document.write(`<p style="font:15px system-ui;padding:24px;color:#14233F">Opening ${NET_NAME[network]} sign-in…</p>`); } catch {} }
  const out = await c.oauth({ action: "start", network, redirect_uri: callbackUrl(), account_id: accountId || null });
  if (out.error) { if (pop) pop.close(); if (out.error === "not_configured") return openSetup(c, network); return c.toast(out.error, "Couldn't start — "); }
  if (!pop) { window.location.assign(out.url); return; }                    // pop-ups blocked: use this tab
  pop.location.href = out.url;
  const onMsg = async (e) => {
    if (e.origin !== location.origin || !e.data || e.data.source !== "cpa360-social-oauth") return;
    window.removeEventListener("message", onMsg);
    if (e.data.error) return c.toast(`${NET_NAME[network]} didn't connect: ${e.data.error}`, "");
    const ex = await c.oauth({ action: "exchange", state: e.data.state, code: e.data.code });
    if (ex.error) return c.toast(ex.error, "Not connected — ");
    openPicker(c, { ...ex, state: e.data.state });
  };
  window.addEventListener("message", onMsg);
}

function openPicker(c, ex) {
  const host = c.root.querySelector("#drawer-host");
  const net = NET_NAME[ex.network] || ex.network;
  const items = ex.candidates || [];
  host.innerHTML = `<div class="bo-scrim" data-close></div>
  <aside class="bo-drawer" role="dialog" aria-modal="true" aria-labelledby="pk-h">
    <header><div><span class="eyebrow">Signed in with ${c.esc(net)}</span><h2 id="pk-h">Choose what CPA360 may post to</h2></div><button class="bo-icon" type="button" data-close aria-label="Close">${c.svg("x")}</button></header>
    <form id="pk-form">
      <p class="bo-muted">${items.length} ${items.length === 1 ? "account" : "pages and accounts"} found. Tick the ones that belong to CPA360.${ex.network === "facebook" ? " Instagram business accounts linked to a Page are listed too." : ""}</p>
      <ul class="bo-pick">${items.map((it, i) => `<li><label><input type="checkbox" name="k" value="${c.esc(it.key)}" ${items.length === 1 || it.already || i === 0 ? "checked" : ""}>
        ${it.picture ? `<img src="${c.esc(it.picture)}" alt="" referrerpolicy="no-referrer">` : `<span class="bo-net" style="--net:${NETWORKS[it.network]?.color}">${c.esc(NETWORKS[it.network]?.short || "")}</span>`}
        <span class="bo-grow"><b>${c.esc(it.name)}</b><span class="bo-sub">${c.esc(NETWORKS[it.network]?.label || it.network)}${it.handle ? " · " + c.esc(it.handle) : ""}${it.followers != null ? ` · ${num(it.followers)} followers` : ""}</span></span>
        ${it.already ? `<span class="badge">Already added — will reconnect</span>` : ""}</label></li>`).join("")}</ul>
      <div id="dr-msg"></div>
      <div class="bo-row bo-form-actions"><button class="btn primary bo-auto" type="submit">Connect selected</button><button class="btn" type="button" data-close>Cancel</button></div>
    </form></aside>`;
  const close = () => (host.innerHTML = "");
  host.querySelectorAll("[data-close]").forEach((b) => (b.onclick = close));
  host.querySelector("#pk-form").onsubmit = async (e) => {
    e.preventDefault();
    const keys = [...host.querySelectorAll('input[name="k"]:checked')].map((i) => i.value);
    if (!keys.length) { host.querySelector("#dr-msg").innerHTML = `<div class="msg err">Tick at least one.</div>`; return; }
    const b = host.querySelector('[type="submit"]'); b.disabled = true;
    const out = c.DEMO ? await demoChoose(c, ex, keys) : await c.oauth({ action: "choose", state: ex.state, keys });
    if (out.error) { host.querySelector("#dr-msg").innerHTML = `<div class="msg err">${c.esc(out.error)}</div>`; b.disabled = false; return; }
    await c.reload(["bo_social_accounts", "bo_social_snapshots"]);
    close(); c.S.ui.socTab = "accounts"; c.render();
    c.toast(`${out.connected} account${out.connected === 1 ? "" : "s"} connected — approved posts now go out automatically.`, "");
  };
}

function openSetup(c, network) {
  const host = c.root.querySelector("#drawer-host"), cb = callbackUrl();
  const steps = {
    facebook: [`Go to <b>developers.facebook.com</b> → My Apps → Create app → type <b>Business</b>.`, `Add the product <b>Facebook Login for Business</b>. Under its settings, add this <b>Valid OAuth Redirect URI</b>:<br><code>${c.esc(cb)}</code>`,
      `Request the permissions: pages_show_list, pages_read_engagement, pages_manage_posts, pages_read_user_content, read_insights, business_management, instagram_basic, instagram_content_publish, instagram_manage_insights. Until Meta approves them (App Review), only people with a role on the app can connect.`,
      `In Supabase → Edge Functions → Secrets, add <code>META_APP_ID</code> and <code>META_APP_SECRET</code> (App settings → Basic).`],
    linkedin: [`Go to <b>linkedin.com/developers</b> → Create app, linked to the CPA360 company page.`, `Products: request <b>Community Management API</b> (LinkedIn reviews this).`,
      `Auth tab → add this <b>Authorized redirect URL</b>:<br><code>${c.esc(cb)}</code>`, `In Supabase → Edge Functions → Secrets, add <code>LINKEDIN_CLIENT_ID</code> and <code>LINKEDIN_CLIENT_SECRET</code>.`],
    x: [`Go to <b>developer.x.com</b> → Projects &amp; Apps → your app → User authentication settings.`, `Turn on <b>OAuth 2.0</b>, type <b>Web App</b>, permissions <b>Read and write</b>, and add this <b>Callback URI</b>:<br><code>${c.esc(cb)}</code>`,
      `In Supabase → Edge Functions → Secrets, add <code>X_CLIENT_ID</code> and <code>X_CLIENT_SECRET</code> (Keys and tokens → OAuth 2.0 Client ID and Secret). Posting may need a paid X API plan.`],
  }[network] || [];
  host.innerHTML = `<div class="bo-scrim" data-close></div>
  <aside class="bo-drawer" role="dialog" aria-modal="true" aria-labelledby="su-h">
    <header><div><span class="eyebrow">One-time setup</span><h2 id="su-h">Set up "Connect with ${c.esc(NET_NAME[network])}"</h2></div><button class="bo-icon" type="button" data-close aria-label="Close">${c.svg("x")}</button></header>
    <div class="bo-setup"><p>Before anyone can press <b>Connect</b>, CPA360 needs its own ${c.esc(NET_NAME[network])} developer app — this is how HubSpot and HighLevel do it too. It takes about 15 minutes, plus the network's own review.</p>
      <ol>${steps.map((x) => `<li>${x}</li>`).join("")}</ol>
      <p class="bo-muted">Once the secrets are saved, come back and press Connect — the button signs you in on ${c.esc(NET_NAME[network])} straight away. Until then you can still connect with <b>Use a token</b>, or post by hand with the share kit.</p>
      <div class="bo-row bo-form-actions"><button class="btn" type="button" data-copycb>Copy the redirect URL</button><button class="btn primary bo-auto" type="button" data-close>OK</button></div></div></aside>`;
  host.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => (host.innerHTML = "")));
  host.querySelector("[data-copycb]").onclick = async (e) => { try { await navigator.clipboard.writeText(cb); e.target.textContent = "Copied ✓"; } catch {} };
}

export async function openFeed(c, accountId) {
  const a = c.byId(c.S.d.bo_social_accounts, accountId); if (!a) return;
  const n = NETWORKS[a.network] || {};
  const host = c.root.querySelector("#drawer-host");
  host.innerHTML = `<div class="bo-scrim" data-close></div>
  <aside class="bo-drawer" role="dialog" aria-modal="true" aria-labelledby="fd-h">
    <header><div><span class="eyebrow">Live feed · straight from ${c.esc(n.label)}</span><h2 id="fd-h">${c.esc(a.name)}</h2></div><button class="bo-icon" type="button" data-close aria-label="Close">${c.svg("x")}</button></header>
    <div id="fd-body" class="bo-feed"><p class="bo-muted">Loading the latest posts…</p></div></aside>`;
  host.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => (host.innerHTML = "")));
  const out = c.DEMO ? { posts: [{ text: "AGM season: five things to prepare (demo)", at: new Date().toISOString(), url: "", likes: 64, comments: 9, shares: 12 }] } : await c.fn({ action: "feed", account_id: a.id });
  const body = host.querySelector("#fd-body"); if (!body) return;
  if (out.error) { body.innerHTML = `<div class="msg err">${c.esc(out.error)}</div>`; return; }
  const P = out.posts || [];
  body.innerHTML = P.length ? P.map((p) => `<article class="bo-feed-item">${p.image ? `<img src="${c.esc(p.image)}" alt="" referrerpolicy="no-referrer">` : ""}
    <div><div class="bo-sub">${p.at ? c.esc(new Date(p.at).toLocaleString("en-ZA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })) : ""}</div>
    <p>${c.esc(String(p.text || "").slice(0, 400)).replace(/\n/g, "<br>") || '<span class="bo-muted">(no text)</span>'}</p>
    <div class="bo-row bo-wrap bo-sub">${p.likes != null ? `<span>♥ ${num(p.likes)}</span>` : ""}${p.comments != null ? `<span>💬 ${num(p.comments)}</span>` : ""}${p.shares != null ? `<span>↻ ${num(p.shares)}</span>` : ""}${p.url ? `<a href="${c.esc(p.url)}" target="_blank" rel="noopener">Open on ${c.esc(n.label)}</a>` : ""}</div></div></article>`).join("")
    : `<p class="bo-muted">No posts on this account yet.</p>`;
}

/* demo mode: pretend a sign-in found these pages */
function demoCandidates(c, network) {
  const has = (n, id) => c.S.d.bo_social_accounts.some((a) => a.network === n && a.external_id === id);
  if (network === "facebook") return [{ key: "facebook:1001", network: "facebook", name: "CPA360 South Africa", followers: 640, already: has("facebook", "1001") }, { key: "instagram:2002", network: "instagram", name: "@cpa360sa", handle: "@cpa360sa", followers: 220, already: has("instagram", "2002") }, { key: "facebook:1003", network: "facebook", name: "GAD Foundation", followers: 1200 }];
  if (network === "linkedin") return [{ key: "linkedin:3001", network: "linkedin", name: "CPA360", handle: "cpa360", followers: 410 }];
  return [{ key: "x:4001", network: "x", name: "CPA360", handle: "@cpa360sa", followers: 95 }];
}
async function demoChoose(c, ex, keys) {
  let n = 0;
  for (const k of keys) {
    const cand = ex.candidates.find((x) => x.key === k); if (!cand) continue;
    const ext = k.split(":")[1];
    const row = c.S.d.bo_social_accounts.find((a) => a.network === cand.network && (a.external_id === ext || (a.id === ex.account_id) || (!a.external_id && !a.token_set)));
    const patch = { token_set: true, connection: "api", external_id: ext, status: "active", followers: cand.followers };
    if (row) await c.db.update("bo_social_accounts", row.id, patch); else await c.db.insert("bo_social_accounts", { network: cand.network, name: cand.name, handle: cand.handle || null, sort: 99, ...patch });
    n++;
  }
  return { ok: true, connected: n };
}

export function openSnippets(c) {
  const host = c.root.querySelector("#drawer-host");
  const sn = snippets(c);
  host.innerHTML = `<div class="bo-scrim" data-close></div>
  <aside class="bo-drawer" role="dialog" aria-modal="true" aria-labelledby="sn-h"><header><div><span class="eyebrow">Social media toolkit</span><h2 id="sn-h">Saved snippets</h2></div><button class="bo-icon" type="button" data-close aria-label="Close">${c.svg("x")}</button></header>
    <form id="sn-form"><p class="bo-muted">One snippet per line: <b>name | text</b>.</p>
      <div class="field bo-wide"><textarea id="sn-text" rows="12">${c.esc(sn.map((s) => `${s.name} | ${s.text}`).join("\n"))}</textarea></div>
      <div id="dr-msg"></div><div class="bo-row bo-form-actions"><button class="btn primary bo-auto" type="submit">Save</button><button class="btn" type="button" data-close>Cancel</button></div></form></aside>`;
  host.querySelectorAll("[data-close]").forEach((b) => (b.onclick = () => (host.innerHTML = "")));
  host.querySelector("#sn-form").onsubmit = async (e) => {
    e.preventDefault();
    const value = host.querySelector("#sn-text").value.split("\n").map((l) => l.split("|")).filter((x) => x.length >= 2 && x[0].trim() && x.slice(1).join("|").trim()).map((x) => ({ name: x[0].trim().slice(0, 40), text: x.slice(1).join("|").trim().slice(0, 1000) }));
    try { const r = await c.db.upsert("bo_settings", { key: "social_snippets", value }, "key"); c.S.d.bo_settings = [...c.S.d.bo_settings.filter((s) => s.key !== "social_snippets"), r]; host.innerHTML = ""; c.render(); }
    catch (err) { host.querySelector("#dr-msg").innerHTML = `<div class="msg err">${c.esc(err.message)}</div>`; }
  };
}

export function wireSocial(c) {
  const r = c.root;
  r.querySelectorAll("[data-stab]").forEach((b) => (b.onclick = () => { c.S.ui.socTab = b.dataset.stab; c.render(); }));
  r.querySelectorAll("[data-snew]").forEach((b) => (b.onclick = () => openComposer(c, null)));
  r.querySelectorAll("[data-spost]").forEach((el) => { el.onclick = () => openComposer(c, el.dataset.spost); el.onkeydown = (e) => { if (e.key === "Enter") openComposer(c, el.dataset.spost); }; });
  r.querySelectorAll("[data-sconnect]").forEach((b) => (b.onclick = () => openConnect(c, b.dataset.sconnect)));
  r.querySelectorAll("[data-soauth]").forEach((b) => (b.onclick = () => { const [n, id] = b.dataset.soauth.split(":"); startOAuth(c, n, id || null); }));
  r.querySelectorAll("[data-sfeed]").forEach((b) => (b.onclick = () => openFeed(c, b.dataset.sfeed)));
  r.querySelectorAll("[data-ssnip]").forEach((b) => (b.onclick = () => openSnippets(c)));
  r.querySelectorAll("[data-srefresh]").forEach((b) => (b.onclick = async () => {
    b.disabled = true; const out = await c.fn({ action: "refresh", account_id: b.dataset.srefresh });
    await c.reload(["bo_social_accounts", "bo_social_snapshots"]); c.render();
    c.toast(out.error ? out.error : `Followers updated: ${num(out.followers)}.`, out.error ? "Couldn't refresh — " : "");
  }));
}

/** Social posts on the Marketing calendar. */
export const calendarItems = (c, d) => c.S.d.bo_social_posts
  .filter((p) => p.status !== "archived" && String(p.scheduled_at || p.published_at || "").slice(0, 10) === d)
  .map((p) => `<button type="button" class="bo-cal-item bo-ci-social bo-ci-${["published", "partly_published"].includes(p.status) ? "published" : p.status === "scheduled" || p.status === "approved" ? "approved" : "drafting"}" data-spost="${p.id}" title="Social post · ${c.esc(POST_STATUS[p.status])}">◇ ${c.esc(p.title)}</button>`);
