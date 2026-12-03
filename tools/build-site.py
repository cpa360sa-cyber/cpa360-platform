"""Builds the CPA360 public website pages (index, approach, platform, funders, about, resources, contact,
privacy, terms) from the copy below. Edit text here, then run:  python3 tools/build-site.py .
All website copy lives in this file, so it can be translated in one place."""
import math, sys, os, html, json

OUT = sys.argv[1]
# The public address of the website, ending in "/". Share previews (WhatsApp, Facebook) need it to show the
# share image; leave "" until the final domain is known (the image path is then relative).
SITE_URL = "https://cpa360sa-cyber.github.io/cpa360-platform/"
E = html.escape

NAVY, GREEN, GOLD = "#1F3864", "#4A7C3F", "#B8892B"

# ------------------------------------------------------------------ logo (Kraal Plot, spec 2.4) ---
def fields_xy(n):
    w, g = (12.5, 3) if n == 6 else (25, 7.5)
    tops = []
    for i in range(n):
        t = i / (n - 1)
        tops.append(round(92 - 76 * math.sin(t * math.pi / 2), 2))
    return [(round(15 + i * (w + g), 2), tops[i], w) for i in range(n)]

def mark(cls="mark", dark=False, micro=False, uid="m", label=None):
    ring = "#F7F5EF" if dark else NAVY
    cols6 = ["#9DB1D8", "#9DB1D8", "#86C277", "#86C277", "#E3B95A", "#E3B95A"] if dark else [NAVY, NAVY, GREEN, GREEN, GOLD, GOLD]
    cols = [cols6[0], cols6[2], cols6[4]] if micro else cols6
    # field tops follow one sine curve across the whole plot: y = 92 at x = 15, y = 16 at x = 105
    curve = lambda x: 92 - 76 * math.sin((x - 15) / 90 * math.pi / 2)
    def field(x, w, c):
        xs = [x + w * k / 6 for k in range(7)]
        pts = " ".join(f"{round(px, 2)},{round(curve(px), 2)}" for px in xs) + f" {round(x + w, 2)},110 {round(x, 2)},110"
        return f'<polygon points="{pts}" fill="{c}"/>'
    rects = "".join(field(x, w, c) for (x, _, w), c in zip(fields_xy(3 if micro else 6), cols))
    a11y = f'role="img" aria-label="{E(label)}"' if label else 'aria-hidden="true"'
    return (f'<svg class="{cls}" viewBox="0 0 120 120" {a11y} focusable="false"><defs><clipPath id="clip-{uid}"><circle cx="60" cy="60" r="45"/></clipPath></defs>'
            f'<circle cx="60" cy="60" r="55.5" fill="none" stroke="{ring}" stroke-width="7"/><g clip-path="url(#clip-{uid})">{rects}</g></svg>')

def brand(dark=False, uid="h"):
    """Logo files from the CPA360 Website Kit v1.0 (assets/site). Descriptor version from 521px up, short version on small phones."""
    if dark:
        return '<a class="brand" href="./"><img src="assets/site/logo-descriptor-reverse.svg" alt="CPA360 home" width="193" height="60"></a>'
    return ('<a class="brand" href="./"><img class="logo-wide" src="assets/site/logo-descriptor.svg" alt="CPA360 home" width="161" height="50">'
            '<img class="logo-short" src="assets/site/logo.svg" alt="CPA360 home" width="122" height="38"></a>')

def fields_deco(dark=False, cls="fields-deco"):
    """Signature graphic: nine strips rising to the right (decoration only)."""
    cols = ["#1F3864"] * 3 + ["#4A7C3F"] * 3 + ["#B8892B"] * 3
    if dark: cols = ["#9DB1D8"] * 3 + ["#86C277"] * 3 + ["#E3B95A"] * 3
    W, H, n, gap = 560, 380, 9, 10
    w = (W - gap * (n - 1)) / n
    out = []
    for i in range(n):
        t = i / (n - 1)
        h = 40 + (H - 40) * math.sin(t * math.pi / 2)
        op = round(0.08 + 0.47 * t, 2) if not dark else round(0.18 + 0.37 * t, 2)
        x = round(i * (w + gap), 1)
        out.append(f'<rect x="{x}" y="{round(H - h, 1)}" width="{round(w, 1)}" height="{round(h, 1)}" rx="3" fill="{cols[i]}" opacity="{op}"/>')
    return f'<svg class="{cls}" viewBox="0 0 {W} {H}" aria-hidden="true" focusable="false" preserveAspectRatio="xMaxYMax meet">{"".join(out)}</svg>'

# ------------------------------------------------------------------ icons (24 grid, 1.8 stroke) ---
P = {
    "governance": '<path d="M4 20h16M6 20v-8m4 8v-8m4 8v-8m4 8v-8M3 9l9-5 9 5z"/>',
    "members": '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><path d="M16 5.5a3 3 0 0 1 0 5.5M17.5 14c2 .6 3 2.4 3 5"/>',
    "finance": '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9v.01M17.5 15v.01"/>',
    "land": '<path d="M12 21s-6-5.5-6-10a6 6 0 1 1 12 0c0 4.5-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>',
    "projects": '<path d="M5 6h14M5 12h10M5 18h7"/>',
    "results": '<path d="M4 17l5-5 4 3 7-7"/><path d="M15 8h5v5"/>',
    "assessment": '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 12l2 2 4-4"/>',
    "platform": '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    "training": '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
    "meetings": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    "security": '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    "offline": '<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r=".8"/>',
    "documents": '<path d="M7 3h7l5 5v13H7z"/><path d="M13 3v6h6M10 13h6M10 17h6"/>',
    "contact": '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    "idcard": '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.5 1.7-2 3-2s2.4.5 3 2M14 10h4M14 14h3"/>',
    "sprout": '<path d="M12 20v-8M12 12c-4 0-6-2.5-6-6 3.5 0 6 2 6 6zM12 12c0-3 2-5.5 6-5.5 0 3.5-2.5 5.5-6 5.5z"/>',
    "gauge": '<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/><path d="M4 20h16"/>',
    "clock": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    "check": '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    "download": '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    "chevron": '<path d="M6 9l6 6 6-6"/>',
    "chat": '<path d="M4 18l1.2-3.6A7.5 7.5 0 1 1 8.4 18z"/>',
    "mail": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    "menu": '<path d="M4 7h16M4 12h16M4 17h16"/>',
    "close": '<path d="M6 6l12 12M18 6L6 18"/>',
}
CHECK = None
KIT_ICONS = {  # copied from CPA360_Website_Kit_v1.0 → 06_Icons/SVG/currentColor (stroke 1.7)
    "assessment": '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v2h6V3M8.5 11l2 2 4-4M8.5 17h7"/>',
    "contact": '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
    "documents": '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    "finance": '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.8"/><path d="M6 9.5v5M18 9.5v5"/>',
    "governance": '<path d="M3 21h18M5 21V10M9.5 21V10M14.5 21V10M19 21V10M2 10l10-6 10 6z"/>',
    "land": '<path d="M2 20l6-9 4 5 3-4 7 8z"/><circle cx="15" cy="6.5" r="2.5"/>',
    "meetings": '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="4" r="1.8"/><circle cx="12" cy="20" r="1.8"/><circle cx="4" cy="12" r="1.8"/><circle cx="20" cy="12" r="1.8"/><path d="M12 6v3M12 15v3M6 12h3M15 12h3"/>',
    "members": '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.4 2.7-6 6-6s6 2.6 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M15.5 14.2c3 .2 5.5 2.6 5.5 5.8"/>',
    "offline": '<path d="M4 9a13 13 0 0 1 16 0M7 12.5a8 8 0 0 1 10 0M10 16a3 3 0 0 1 4 0"/><circle cx="12" cy="19.5" r="1"/><path d="M3 3l18 18"/>',
    "platform": '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4M6 13l3-3 3 2 5-5"/>',
    "projects": '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
    "results": '<path d="M4 20V14M10 20V10M16 20V6M21 20H3"/><path d="M4 9l6-4 6 2 5-4"/>',
    "security": '<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><rect x="9" y="11" width="6" height="5" rx="1"/><path d="M10 11V9.5a2 2 0 0 1 4 0V11"/>',
    "training": '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.6 2.7 3 6 3s6-1.4 6-3v-5M22 9v6"/>',
}
def icon(name, label=None):
    a = f'role="img" aria-label="{E(label)}"' if label else 'aria-hidden="true"'
    if name in KIT_ICONS:
        return f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" {a} focusable="false">{KIT_ICONS[name]}</svg>'
    return f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" {a} focusable="false">{P[name]}</svg>'

CHECK = icon("check")
# ------------------------------------------------------------------ shell ---
NAV = [("approach.html", "Our approach", "approach"), ("platform.html", "The platform", "platform"), ("funders.html", "For funders", "funders"),
       ("about.html", "About us", "about"), ("resources.html", "Resources", "resources"), ("contact.html", "Contact", "contact")]
PHONE, TEL, WA, MAIL = "079 552 4163", "tel:+27795524163", "https://wa.me/27795524163", "cpa360sa@gmail.com"

def header(active):
    items = "".join(f'<li><a href="{h}"{" aria-current=\"page\"" if k == active else ""}>{t}</a></li>' for h, t, k in NAV)
    return f'''<a class="skip" href="#main">Skip to content</a>
<header class="site-header"><div class="wrap">
  {brand(uid="h")}
  <nav class="main-nav" aria-label="Main">{"<ul>" + items + "</ul>"}</nav>
  <div class="hdr-actions">
    <a class="signin desk" href="app.html" data-signin>Sign in</a>
    <a class="btn btn-primary hdr-cta" href="contact.html"><span class="long">Book a free assessment</span><span class="short">Book</span></a>
    <button class="menu-btn" id="menu-btn" type="button" aria-expanded="false" aria-controls="menu-sheet">{icon("menu")}<span>Menu</span></button>
  </div>
</div></header>
<div class="sheet" id="menu-sheet" role="dialog" aria-modal="true" aria-label="Menu" hidden>
  <div class="sheet-top">{brand(uid="s")}<button class="menu-btn" type="button" data-close-menu>{icon("close")}<span>Close</span></button></div>
  <nav aria-label="Main (mobile)"><ul>{items}<li><a href="app.html" data-signin>Sign in</a></li></ul></nav>
  <a class="btn btn-primary" href="contact.html">Book a free assessment</a>
  <a class="btn btn-secondary" href="{TEL}" style="margin-top:12px;">Call {PHONE}</a>
</div>'''

FOOTER = f'''<footer class="site-footer"><div class="wrap">
  <div class="foot-grid">
    <div>{brand(dark=True, uid="f")}
      <p class="slogan">Governance you can prove.</p>
      <p>A joint venture of GAD Foundation NPC and Afribot Solutions (Pty) Ltd.</p></div>
    <nav aria-labelledby="f1"><h2 id="f1">CPA360</h2><ul><li><a href="approach.html">Our approach</a></li><li><a href="platform.html">The platform</a></li><li><a href="funders.html">For funders</a></li><li><a href="about.html">About us</a></li></ul></nav>
    <nav aria-labelledby="f2"><h2 id="f2">Help</h2><ul><li><a href="resources.html">Resources</a></li><li><a href="resources.html#faq">FAQ</a></li><li><a href="contact.html">Book an assessment</a></li><li><a href="app.html" data-signin>Sign in</a></li></ul></nav>
    <div><h2>Contact</h2><p style="margin:0 0 6px;color:#fff;">Mongezi Mlambo</p><p style="margin:0 0 6px;"><a class="tel" href="{TEL}">{PHONE}</a></p><p style="margin:0;"><a class="mail" href="mailto:{MAIL}">{MAIL}</a></p></div>
  </div>
  <div class="foot-bottom">
    <p>CPA360 strengthens how CPAs are run. It does not manage your CPA, guarantee financial returns or provide funding.</p>
    <nav aria-label="Legal"><a href="privacy.html">Privacy notice (POPIA)</a><a href="terms.html">Terms of use</a><span>&copy; <span data-year>2026</span> CPA360</span></nav>
  </div>
</div></footer>'''

ORG_LD = {"@context": "https://schema.org", "@type": "Organization", "name": "CPA360", "slogan": "Governance you can prove.",
          "description": "Governance programme and digital platform for South African Communal Property Associations. A joint venture of GAD Foundation NPC and Afribot Solutions (Pty) Ltd.",
          "telephone": "+27795524163", "email": MAIL, "logo": SITE_URL + "assets/site/mark.svg", "url": SITE_URL}

def page(fname, active, title, desc, body, extra_ld=None):
    lds = [ORG_LD] + ([extra_ld] if extra_ld else [])
    ld = "".join(f'<script type="application/ld+json">{json.dumps(x, ensure_ascii=False)}</script>' for x in lds)
    doc = f'''<!doctype html>
<html lang="en-ZA">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{E(title)}</title>
<meta name="description" content="{E(desc)}">
<meta property="og:title" content="{E(title)}">
<meta property="og:description" content="{E(desc)}">
<meta property="og:type" content="website">
<link rel="canonical" href="{SITE_URL}{"" if fname == "index.html" else fname}">
<meta property="og:url" content="{SITE_URL}{"" if fname == "index.html" else fname}">
<meta name="theme-color" content="#14233F">
<link rel="icon" href="assets/site/icons/favicon.ico" sizes="48x48">
<link rel="icon" href="assets/site/icons/favicon.svg" type="image/svg+xml">
<link rel="icon" type="image/png" sizes="32x32" href="assets/site/icons/favicon-32x32.png">
<link rel="apple-touch-icon" href="assets/site/icons/apple-touch-icon.png">
<link rel="mask-icon" href="assets/site/icons/safari-pinned-tab.svg" color="#1F3864">
<link rel="manifest" href="assets/site/icons/site.webmanifest">
<meta property="og:image" content="{SITE_URL}assets/site/share-1200x630.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Young+Serif&display=swap">
<link rel="stylesheet" href="./site.css">
{ld}
</head>
<body>
{header(active)}
<main id="main" tabindex="-1">
{body}
</main>
{FOOTER}
<script src="./config.js"></script>
<script src="./src/site.js"></script>
</body>
</html>
'''
    with open(os.path.join(OUT, fname), "w") as f:
        f.write(doc)

def crumbs(name):
    return f'<nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="./">Home</a></li><li aria-current="page">{name}</li></ol></nav>'

def banner(name, h1, lead, extra="", cls="", deco=True, right=""):
    inner = f'<div class="banner-text">{crumbs(name)}<h1>{h1}</h1><p class="lead">{lead}</p>{extra}</div>'
    if right: inner = f'<div class="banner-grid">{inner}{right}</div>'
    return f'<section class="banner {cls}"><div class="wrap">{inner}</div>{fields_deco() if deco else ""}</section>'

def cta_band(h2, line, btn_text="Book a free assessment", href="contact.html", wrap_section=True):
    band = f'<div class="cta-band"><div><h2>{h2}</h2><p>{line}</p></div><a class="btn btn-on-dark" href="{href}">{btn_text}</a></div>'
    return f'<section class="section"><div class="wrap">{band}</div></section>' if wrap_section else band

def head(eyebrow, h2, lead=None, hid=None):
    i = f' id="{hid}"' if hid else ""
    return f'<div class="head">{f"<p class=\"eyebrow\">{eyebrow}</p>" if eyebrow else ""}<h2{i}>{h2}</h2>{f"<p class=\"lead\">{lead}</p>" if lead else ""}</div>'

PHASE_COL = {"Stabilise": NAVY, "Build": GREEN, "Sustain": GOLD}
STAGES = [
    ("Assess", "Stabilise", "Baseline and Score", "We meet the committee, review the constitution, registers, minutes, finances and land records, and score all nine domains.", "A baseline Institutional Score and an agreed recovery plan."),
    ("Recover", "Stabilise", "Lawful committee, AGM held, returns ready", "Restore legal standing: verify households, prepare and hold the AGM, elect or confirm the committee, and prepare overdue returns.", "A lawful committee, AGM minutes on file and returns ready to submit."),
    ("Stabilise", "Stabilise", "Monthly systems running", "Set up the CPA Master File, monthly committee meetings, a simple budget, bank controls and an action tracker.", "Three months of minutes, statements and tracker updates in the Master File."),
    ("Professionalise", "Build", "The CPA runs itself", "Policies, delegations of authority, procurement and HR routines, and training so committee members can run them.", "Approved policies and a committee that runs a full cycle without support."),
    ("Productivise", "Build", "Land working", "Land-use rules, an asset register and the first productive projects with owners, plans and reports.", "Allocated land in use and projects reporting against plan."),
    ("Commercialise", "Sustain", "Own-source income", "Business cases, partner selection and fair contracts that bring income back to the CPA and its members.", "Signed agreements and own-source income in the books."),
    ("Scale", "Sustain", "Investment-ready", "Package the evidence so funders, lenders and investors can back the CPA with confidence.", "An investment-ready file and a Score in the Mature band."),
]
DOMAINS = [("Governance", 15), ("Finance", 15), ("Beneficiaries", 12), ("Land &amp; Assets", 12), ("Productivity", 12), ("Administration", 10), ("Commercialisation", 8), ("Compliance", 8), ("Investment readiness", 8)]
BANDS = [("Critical", "0 – 30", "#8E2B23"), ("Foundational", "31 – 50", GOLD), ("Developing", "51 – 70", "#9DB1D8"), ("Consolidating", "71 – 85", GREEN), ("Mature", "86 – 100", NAVY)]

# =================================================================== HOME ===
def home():
    bars = [("Governance", 11, 15, NAVY), ("Beneficiaries", 7, 12, NAVY), ("Finance", 10, 15, GREEN), ("Land &amp; Assets", 9, 12, GREEN), ("Productivity", 6, 12, GOLD)]
    bar_html = "".join(f'<div class="dbar"><span>{n}</span><span class="track" aria-hidden="true"><i style="width:{round(a / b * 100)}%;background:{c}"></i></span><b>{a}/{b}</b></div>' for n, a, b, c in bars)
    score = f'''<aside class="score-card" aria-labelledby="sc-t">
      <div class="top"><div><p class="small-label" id="sc-t" style="margin:0;">Institutional score</p><p class="muted" style="margin:4px 0 0;">Sample CPA · baseline assessment</p></div><span class="badge">Developing</span></div>
      <p class="score-num">68 <small>/ 100</small></p>
      {bar_html}
      <p class="caption">Illustrative figures. Every CPA gets its own baseline in the first assessment.</p></aside>'''
    pillars = [("People", NAVY), ("Land", NAVY), ("Governance", GREEN), ("Productivity", GREEN), ("Prosperity", GOLD)]
    problems = [("Weak governance systems", "Committees out of term, AGMs missed, resolutions not recorded."), ("Incomplete beneficiary records", "Registers that are out of date, disputed or missing households."),
        ("Poor document control", "Title deeds, minutes and contracts scattered or lost."), ("Financial control gaps", "No budgets, no statements, unclear signing authority."),
        ("Unclear land allocation", "No agreed rules for who uses which land, and on what terms."), ("Underutilised assets", "Land, buildings and equipment standing idle."),
        ("Weak project management", "Projects start without plans, owners or reporting."), ("Limited commercial readiness", "No business case, partners or contracts in place."),
        ("Funding readiness gaps", "Funders ask for evidence the CPA cannot produce."), ("Poor performance visibility", "Members cannot see what the committee has done.")]
    mods = [("governance", "Governance", "Meetings, quorum, resolutions and conflicts of interest."), ("members", "Beneficiaries", "A verified register of members and households."), ("documents", "Administration", "The CPA Master File and action tracker."),
        ("finance", "Finance", "Budgets, statements and approvals."), ("assessment", "Procurement", "Quotes, suppliers and fair buying."), ("idcard", "HR", "Staff, contracts and delegations."),
        ("land", "Land &amp; Assets", "Title, parcels, allocations and assets."), ("sprout", "Productivity", "Getting land and assets working."), ("projects", "Projects", "Plans, owners, milestones and reports."),
        ("results", "Commercialisation", "Business cases, partners and contracts."), ("gauge", "Performance", "The Institutional Score and reports.")]
    heights = [44, 70, 96, 122, 148, 172, 196]
    journey = "".join(f'<li><span class="col" style="height:{h}px;background:{PHASE_COL[ph]};animation-delay:{i * 60}ms" aria-hidden="true"></span><span class="small-label">Stage {i + 1} · {ph}</span><h3>{n}</h3><p>{o}</p></li>'
                      for i, ((n, ph, o, _, _), h) in enumerate(zip(STAGES, heights)))
    ways = [(NAVY, "CPA360 Assessment", "A baseline Institutional Score across nine domains, and a practical plan for what to fix first."), (NAVY, "Professionalisation", "Recover and stabilise: a lawful committee, an AGM held, records in order and monthly systems running."),
        (GREEN, "Managed Services", "Back-office support on the platform while your own people build the skills to run it."), (GOLD, "Productivity &amp; Commercialisation", "Put land and assets to work, and build own-source income with the right partners.")]
    body = f'''
<section class="hero"><div class="wrap"><div class="hero-grid">
  <div>
    <p class="eyebrow">Your CPA institutional operating system</p>
    <h1>Transform your CPA into a stronger institution.</h1>
    <p class="lead">CPA360 helps Communal Property Associations run lawful meetings, keep proper records, manage money well and put their land to work, with the evidence to show it.</p>
    <div class="btn-row"><a class="btn btn-primary" href="contact.html">Start your CPA assessment</a><a class="btn btn-secondary" href="contact.html?i=question">Book a consultation</a></div>
    <p class="slogan">Governance you can prove.</p>
  </div>
  {score}
</div></div>{fields_deco()}</section>

<section class="pillars" aria-label="What CPA360 strengthens"><div class="wrap"><ul>{"".join(f'<li><i style="background:{c}" aria-hidden="true"></i>{n}</li>' for n, c in pillars)}</ul></div></section>

<section class="section" aria-labelledby="h-problem"><div class="wrap">
  <div class="problem-grid">
    <div><p class="eyebrow">The problem</p><h2 id="h-problem">Four in five CPAs are non-compliant.</h2>
      <p class="lead">The land has been restored. What is missing is the institution behind it: the meetings, records, money controls and plans that let a community hold, use and grow what it owns. This is an institutional problem, not a land problem.</p></div>
    <figure class="stat-panel" style="margin:0;">
      <p style="margin:0;"><span class="stat-big">1,743</span> <span class="muted" style="font-size:16px;">registered CPAs</span></p>
      <div class="stack" aria-hidden="true"><i style="width:{207 / 1743 * 100:.1f}%;background:{GREEN}"></i><i style="width:{124 / 1743 * 100:.1f}%;background:{GOLD}"></i><i style="width:{1385 / 1743 * 100:.1f}%;background:{NAVY}"></i></div>
      <div class="stack-legend"><div><b>207</b><span><i style="background:{GREEN}"></i>compliant</span></div><div><b>124</b><span><i style="background:{GOLD}"></i>partially compliant</span></div><div><b>1,385</b><span><i style="background:{NAVY}"></i>non-compliant</span></div></div>
      <figcaption class="caption" style="margin-top:14px;">Source: CPA Annual Report 2024/25, briefed to Parliament on 15 October 2025. Non-compliance rose from 75% to 82%.</figcaption>
    </figure>
  </div>
  <ol class="grid g180" style="list-style:none;padding:0;margin:40px 0 0;" aria-label="Ten common problems">{"".join(f'<li class="card" style="padding:18px;"><span class="num">{i + 1:02d}</span><h3 style="font-size:16px;">{t}</h3><p style="font-size:14px;">{d}</p></li>' for i, (t, d) in enumerate(problems))}</ol>
</div></section>

<section class="section white" aria-labelledby="h-sol"><div class="wrap">
  {head("The solution", "One platform. One institutional view.", "Eleven modules cover the whole life of a CPA, from the register of members to the first commercial contract. Each one feeds the Institutional Score, so progress is measured, not claimed.", "h-sol")}
  <ul class="grid" style="list-style:none;padding:0;margin:0;">{"".join(f'<li class="mod"><span class="ic">{icon(i)}</span><div><h3>{t}</h3><p>{d}</p></div></li>' for i, t, d in mods)}</ul>
  <p style="margin:28px 0 0;"><a class="link-cta" href="platform.html">Explore the platform →</a></p>
</div></section>

<section class="section" aria-labelledby="h-j"><div class="wrap">
  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-end;gap:16px;">
    {head("The journey", "Seven stages from recovery to investment-ready.", None, "h-j").replace('class="head"', 'class="head" style="margin:0;"')}
    <p class="legend" aria-label="Phases"><span><i style="background:{NAVY}"></i>Stabilise</span><span><i style="background:{GREEN}"></i>Build</span><span><i style="background:{GOLD}"></i>Sustain</span></p>
  </div>
  <ol class="journey">{journey}</ol>
  <p style="margin:28px 0 0;"><a class="link-cta" href="approach.html">See how each stage works →</a></p>
</div></section>

<section class="section white" aria-labelledby="h-score"><div class="wrap"><div class="split">
  <div><p class="eyebrow">The Institutional Score</p><h2 id="h-score">100 points. Nine domains. One honest number.</h2>
    <p class="lead">Every point is backed by a document in the CPA Master File: minutes, registers, statements, title records. Members, the Department and funders see the same evidence.</p>
    <ul class="bands" aria-label="Maturity bands">{"".join(f'<li><i style="background:{c}" aria-hidden="true"></i><b>{n}</b><span>{r}</span></li>' for n, r, c in BANDS)}</ul></div>
  <ul class="tiles" style="list-style:none;padding:0;margin:0;" aria-label="Points per domain">{"".join(f'<li class="tile"><span>{n}</span><b>{p}<span class="sr-only"> points</span></b></li>' for n, p in DOMAINS)}</ul>
</div></div></section>

<section class="section" aria-labelledby="h-ways"><div class="wrap">
  {head("Ways to work with us", "Start where your CPA is today.", None, "h-ways")}
  <ul class="grid" style="list-style:none;padding:0;margin:0;">{"".join(f'<li class="card"><span class="bar-pill" style="background:{c}" aria-hidden="true"></span><h3 class="serif">{t}</h3><p>{d}</p><p style="margin-top:16px;"><a class="link-cta" href="approach.html#engage">Learn more<span class="sr-only"> about {t}</span> →</a></p></li>' for c, t, d in ways)}</ul>
  <div class="teaser" style="margin-top:48px;">
    <div><p class="eyebrow">For funders and partners</p><h2>Fund progress you can verify.</h2><p style="margin:10px 0 0;font-size:16px;">Each tranche is released at a gate, against evidence in the Master File. You see the Score move, document by document.</p></div>
    <a class="btn btn-green" href="funders.html">See the funder case</a>
  </div>
</div></section>

<section class="final" aria-labelledby="h-final"><div class="wrap" style="position:relative;z-index:1;">
  <h2 id="h-final">Your land deserves a stronger institution behind it.</h2>
  <p>Book a free assessment. We will meet your committee, review your records and give you a baseline Score and a clear first step.</p>
  <div class="btn-row" style="align-items:center;"><a class="btn btn-on-dark" href="contact.html">Book a free assessment</a><a class="tel" href="{TEL}">Call Mongezi · {PHONE}</a></div>
</div>{fields_deco(dark=True)}</section>'''
    page("index.html", "", "CPA360 · Governance you can prove", "CPA360 helps Communal Property Associations run lawful meetings, keep proper records, manage money and put land to work. Book a free assessment.", body)

# =================================================================== APPROACH ===
def approach():
    phases = [("Stages 1 – 3", "Stabilise", "navy", "Get the CPA lawful and in control: a valid committee, an AGM held, a true register and basic monthly systems."),
              ("Stages 4 – 5", "Build", "green", "Make the systems routine so the CPA runs itself, and start putting land and assets to work."),
              ("Stages 6 – 7", "Sustain", "gold", "Earn own-source income and become a partner that investors and lenders can trust.")]
    rows = "".join(f'''<li class="stage-row"><div class="stage-id"><span class="stage-tile" style="background:{PHASE_COL[ph]}" aria-hidden="true">{i + 1}</span><div><h3>{n}</h3><span>Stage {i + 1} · {ph}</span></div></div>
      <div><p class="small-label">What happens</p><p>{w}</p></div><div class="gate"><p class="small-label">The gate</p><p>{g}</p></div></li>''' for i, (n, ph, _, w, g) in enumerate(STAGES))
    roles = [("Members", "Elect the committee, attend the AGM, approve big decisions and see the Score."), ("Committee", "Runs the CPA, takes decisions, signs off documents and owns the plan."),
             ("CPA360", "Assesses, trains, sets up systems on the platform and checks evidence at each gate."), ("Department and funders", "See the same evidence and the Score, so support can follow progress.")]
    eng = [("Stage 1", "var(--navy)", "CPA360 Assessment", "A baseline across nine domains and a practical recovery plan.", "Any CPA that wants to know where it stands."),
           ("Stages 2 – 4", "var(--navy)", "Professionalisation", "Hands-on support to recover, stabilise and professionalise.", "CPAs that are non-compliant or partly compliant."),
           ("Any stage", "var(--green-text)", "Managed Services", "Ongoing back-office support on the platform while local capacity grows.", "CPAs without staff to keep records and finances current."),
           ("Stages 5 – 7", "var(--gold-text)", "Productivity &amp; Commercialisation", "Turn land and assets into projects and income.", "Stable CPAs ready to grow.")]
    body = banner("Our approach", "Recover first. Then build. Then grow.", "CPA360 takes a CPA through seven stages in three phases. Each stage ends at a gate: the committee shows the evidence, and only then does the next stage begin.") + f'''
<section class="section" aria-labelledby="h-ph"><div class="wrap">
  <h2 id="h-ph" style="margin-bottom:28px;">Three phases</h2>
  <ul class="grid g300" style="list-style:none;padding:0;margin:0;">{"".join(f'<li class="card top-{c}"><p class="small-label">{s}</p><h3 class="serif" style="margin:6px 0 4px;">{n}</h3><p>{d}</p></li>' for s, n, c, d in phases)}</ul>
  <h2 style="margin:64px 0 28px;" id="stages">Seven stages, each with a gate</h2>
  <ol style="list-style:none;padding:0;margin:0;">{rows}</ol>
</div></section>
<section class="section white" aria-labelledby="h-charge"><div class="wrap">
  {head(None, "Your committee stays in charge", "CPA360 does not manage your CPA. We build the systems and the skills, and the people you elected make the decisions.", "h-charge")}
  <div class="table-box" role="region" aria-label="Who does what" tabindex="0"><table><thead><tr><th scope="col">Who</th><th scope="col">Their part</th></tr></thead><tbody>{"".join(f"<tr><td>{a}</td><td>{b}</td></tr>" for a, b in roles)}</tbody></table></div>
</div></section>
<section class="section" aria-labelledby="engage"><div class="wrap">
  <h2 id="engage" style="margin-bottom:28px;">Four ways to engage</h2>
  <ul class="grid engage" style="list-style:none;padding:0;margin:0;">{"".join(f'<li class="card"><span class="stages" style="color:{c}">{s}</span><h3 class="serif">{t}</h3><p>{d}</p><p class="best"><b>Best for:</b> {b}</p></li>' for s, c, t, d, b in eng)}</ul>
  <p class="muted" style="margin-top:20px;">The first assessment conversation is free. Fees for the next stages are agreed with each CPA after the assessment, based on its size, its stage and who is funding the work.</p>
</div></section>''' + cta_band("Every CPA starts at Stage 1.", "Book a free assessment and get your baseline Score.")
    page("approach.html", "approach", "Our approach · CPA360", "Seven stages in three phases, from recovery to investment-ready. Each stage ends at a gate backed by evidence. Your committee stays in charge.", body)

# =================================================================== PLATFORM ===
def platform():
    rel = [("Release 1", "Recover", NAVY, "Get lawful and in control.", ["Meetings, AGM, quorum and resolutions", "Conflict of interest register", "CPA Master File", "Action Tracker", "Household verification", "Institutional Score"]),
           ("Release 2", "Build", "#3B6532", "Run the CPA as an organisation.", ["Finance: budgets, statements, approvals", "Beneficiary disputes", "HR and staff records", "Land and asset register", "Delegation of authority approvals"]),
           ("Release 3", "Grow", "#8A5A0B", "Put land to work and report impact.", ["Projects and milestones", "Productivity tracking", "Commercialisation pipeline", "Impact reporting", "Compliance report"])]
    mf = ["Constitution", "Member register", "Minutes and resolutions", "Financial statements", "Title and land records", "Contracts and agreements"]
    trust = [("security", "Your data stays yours", "The CPA owns its records. Access is set by role, and personal information is handled under POPIA."),
             ("clock", "Every action recorded", "Who changed what, and when, is kept for every record, so decisions can be checked later."),
             ("offline", "Light on data", 'Pages are built to load on a phone over a slow connection in rural areas, and every form has a paper version for places without signal.'),
             ("training", "Training included", "Committee members and administrators are trained to use the platform themselves.")]
    shot = f'''<figure class="app-shot" style="margin-bottom:0;"><div class="app-bar" aria-hidden="true"><i></i><i></i><i></i><span style="margin-left:8px;">Sample CPA · Dashboard</span></div>
      <div class="app-body"><div class="app-side" aria-hidden="true">{"".join(f'<span class="{"on" if s == "Dashboard" else ""}">{s}</span>' for s in ["Dashboard", "Governance", "Members", "Master File", "Finance", "Land &amp; Assets", "Projects", "Reports"])}</div>
      <div class="app-main">
        <div class="app-card"><p class="small-label">Institutional score</p><p style="margin:6px 0 2px;"><span style="font:400 34px/1 var(--serif);color:var(--navy)">68</span> <span class="muted">/ 100 · Developing</span></p><p style="color:var(--green-text);font-weight:600;margin:0;">+14 since baseline</p></div>
        <div class="app-card"><p class="small-label">Next meeting</p><p style="font:400 19px/1.2 var(--serif);color:var(--ink);margin:6px 0 4px;">Annual General Meeting</p><p class="muted" style="margin:0;font-size:12.5px;">Notice sent · quorum tracker ready</p></div>
        <div class="app-card"><p class="small-label">Action tracker</p><div class="row"><span>Bank mandate updated</span><b style="color:var(--green-text)">Done</b></div><div class="row"><span>Household verification</span><b style="color:var(--gold-text)">In progress</b></div><div class="row"><span>Annual return</span><b style="color:var(--navy)">Due</b></div></div>
      </div></div><figcaption class="sr-only">Illustrative view of the CPA360 dashboard with sample data: an Institutional Score of 68 out of 100, the next Annual General Meeting, and three actions.</figcaption></figure>'''
    body = f'''<section class="banner"><div class="wrap"><div class="banner-text">{crumbs("The platform")}<h1>Everything your CPA does, in one place, with proof.</h1>
  <p class="lead">The CPA360 platform keeps the meetings, members, money, land and projects of a CPA in one secure system. Every action leaves a record, and every record counts toward the Score.</p></div>{shot}</div></section>
<section class="section" aria-labelledby="h-rel"><div class="wrap">
  {head("Modules", "Built in the order a CPA needs it", "Release 1 covers what a CPA needs to recover. Releases 2 and 3 add what it needs to build and grow.", "h-rel")}
  <ul class="grid g300" style="list-style:none;padding:0;margin:0;">{"".join(f'<li class="card release"><div class="top"><h3 class="serif">{r}</h3><span class="pill" style="background:{c}">{s}</span></div><p>{d}</p><ul class="checks">{"".join(f"<li>{CHECK}<span>{x}</span></li>" for x in items)}</ul></li>' for r, s, c, d, items in rel)}</ul>
</div></section>
<section class="section white" aria-labelledby="h-mf"><div class="wrap"><div class="split" style="align-items:center;">
  <div><p class="eyebrow">The CPA Master File</p><h2 id="h-mf">One home for every document that matters</h2>
  <p class="lead">Constitution, registers, minutes, resolutions, statements, title records and contracts, kept in eleven categories. Nothing is lost when a committee changes, and every claim on the Score points to a document.</p></div>
  <div class="mf" role="list" aria-label="Examples of Master File categories">{"".join(f'<div role="listitem">{icon("documents")}{x}</div>' for x in mf)}</div>
</div></div></section>
<section class="section" aria-labelledby="h-trust"><div class="wrap">
  <h2 id="h-trust" style="margin-bottom:28px;">Made for how CPAs really work</h2>
  <ul class="grid" style="list-style:none;padding:0;margin:0;">{"".join(f'<li class="card"><span class="ic tint" style="margin-bottom:16px;">{icon(i)}</span><h3>{t}</h3><p>{d}</p></li>' for i, t, d in trust)}</ul>
</div></section>''' + cta_band("See the platform with your own CPA's records.", "Platform access and training come with every engagement.", "Book a demonstration", "contact.html?i=demo")
    page("platform.html", "platform", "The platform · CPA360", "Meetings, members, money, land and projects of a CPA in one secure system. Every action leaves a record that counts toward the Institutional Score.", body)

# =================================================================== FUNDERS ===
def funders():
    vfm = [("01", NAVY, "You pay for evidence, not activity", "Tranches are released at gates, once the documents are in the Master File."), ("02", NAVY, "One measure across your portfolio", "Every CPA reports on the same 100-point Score, so results can be compared."),
           ("03", GREEN, "Systems that outlast the grant", "Committees are trained to run the platform, so progress continues after support ends."), ("04", "#8A5A0B", "Ready for the next investor", "A stable, documented CPA can attract other capital to the land you helped restore.")]
    flow = [("Step 1", "Choose pilots", "Agree a set of named CPAs with you and the Department.", "background:var(--ivory);border:1px solid var(--line)", ""),
            ("Step 2", "Fund Stabilise", "Assess, Recover and Stabilise, with platform access and training.", f"background:{NAVY}", "dark"),
            ("Gate", "Stabilise gate", "Lawful committee, AGM held, monthly systems running.", "background:var(--navy-tint)", ""),
            ("Step 3", "Fund Build", "Only for CPAs that passed. Professionalise and Productivise.", "background:#3B6532", "dark"),
            ("Review", "Month 12 review", "You sit at the table to review the Scores and decide what comes next.", "background:var(--gold-tint)", "")]
    port = [("CPA A", 34, 61), ("CPA B", 22, 48), ("CPA C", 41, 72), ("CPA D", 18, 39)]
    asks = [("Ask 1", "Funding", "Fund Stabilise for named pilot CPAs, then Build for those that pass the gate."), ("Ask 2", "Introductions", "Connect us with CPAs, municipalities and partners in your network."),
            ("Ask 3", "A seat at the Month 12 review", "Help judge the evidence and shape the next phase.")]
    risks = [("Committee disputes stall progress", "Funding pauses at the gate; disputes are logged and mediated through the Beneficiaries module."), ("Records are missing or out of date", "Household verification in Recover rebuilds the register before anything else."),
             ("Funds are misused", "Tranches released at gates, delegation of authority approvals and statements kept in the Master File."), ("The CPA depends on CPA360", "Training at every stage; Managed Services tapers as local capacity grows."),
             ("Personal information is exposed", "Role-based access and POPIA-aligned handling of member data.")]
    extra = '<div class="btn-row"><a class="btn btn-green" href="contact.html?i=funder_brief">Request the funder brief</a><a class="btn btn-green-outline" href="approach.html#stages">How the stages work</a></div>'
    body = banner("For funders and partners", "Fund progress you can verify.", "Restored land only creates value when the institution behind it works. CPA360 turns support for CPAs into measured, evidence-backed progress, released one gate at a time.", extra, "green") + f'''
<section class="section flush" aria-labelledby="h-vfm"><div class="wrap">
  {head("Value for money", "Why every rand works harder", None, "h-vfm")}
  <ul class="grid" style="list-style:none;padding:0;margin:0;">{"".join(f'<li class="card"><span class="big-n" style="color:{c}">{n}</span><h3>{t}</h3><p>{d}</p></li>' for n, c, t, d in vfm)}</ul>
  <ul class="grid g210" style="list-style:none;padding:0;margin:16px 0 0;" aria-label="Unit costs">{"".join(f'<li class="dashed"><span class="small-label">{t}</span><b>{v}</b><span class="muted" style="font-size:13px;">{n}</span></li>' for t, v, n in [("Cost per CPA, Stabilise", "Fixed per pilot", "Set in the funder brief for the named CPAs."), ("Cost per CPA, Build", "Only if the gate is passed", "No Build spend on a CPA that has not passed Stabilise."), ("Cost per Score point gained", "Reported every quarter", "Spend divided by verified Score movement.")])}</ul>
</div></section>
<section class="section white" aria-labelledby="h-flow"><div class="wrap">
  {head("How funding flows", "Released at gates, against evidence", "Start by funding Stabilise for named pilot CPAs. Fund Build only for those that pass the Stabilise gate.", "h-flow")}
  <ol class="flow">{"".join(f'<li class="{k}" style="{st}"><span class="small-label">{s}</span><h3>{t}</h3><span>{d}</span></li>' for s, t, d, st, k in flow)}</ol>
</div></section>
<section class="section" aria-labelledby="h-see"><div class="wrap"><div class="split" style="align-items:center;">
  <div><p class="eyebrow">What you see</p><h2 id="h-see">One portfolio view, every quarter</h2><p class="lead">Each CPA you support reports on the same 100-point Score, so you can compare progress across a portfolio, and open the documents behind any number.</p></div>
  <figure class="portfolio" style="margin:0;"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;"><b style="color:var(--ink);font-size:15px;">Pilot portfolio · Score</b><span class="muted" style="font-size:13px;">Baseline → Month 12</span></div>
    <table><thead><tr><th scope="col">CPA</th><th scope="col">Baseline</th><th scope="col">Progress</th><th scope="col">Now</th></tr></thead><tbody>{"".join(f'<tr><td>{n}</td><td>{a}</td><td><span class="track" aria-hidden="true"><i style="width:{b}%;background:{GREEN}"></i></span></td><td><b style="color:var(--ink)">{b}</b></td></tr>' for n, a, b in port)}</tbody></table>
    <figcaption class="caption">Illustrative layout. Real reports use each CPA's verified Score.</figcaption></figure>
</div>
  <h2 style="margin:72px 0 28px;" id="h-asks">What we are asking partners for</h2>
  <ul class="grid g300" style="list-style:none;padding:0;margin:0;" aria-labelledby="h-asks">{"".join(f'<li class="card"><p class="eyebrow" style="font-size:12px;margin-bottom:8px;">{a}</p><h3 class="serif">{t}</h3><p>{d}</p></li>' for a, t, d in asks)}</ul>
</div></section>
<section class="section white" aria-labelledby="h-risk"><div class="wrap">
  <h2 id="h-risk" style="margin-bottom:28px;">Risks, and how they are controlled</h2>
  <div class="table-box" role="region" aria-label="Risk and control table" tabindex="0"><table><thead><tr><th scope="col">Risk</th><th scope="col">Control</th></tr></thead><tbody>{"".join(f"<tr><td>{a}</td><td>{b}</td></tr>" for a, b in risks)}</tbody></table></div>
  <p class="muted" style="margin-top:16px;">CPA360 does not manage your CPA, guarantee financial returns or provide funding. Outcomes depend on each CPA's members and committee.</p>
</div></section>''' + cta_band("Let's choose the pilot CPAs together.", f'Mongezi Mlambo · <a href="{TEL}">{PHONE}</a> · <a href="mailto:{MAIL}">{MAIL}</a>', "Request the funder brief", "contact.html?i=funder_brief")
    page("funders.html", "funders", "For funders and partners · CPA360", "Fund CPA progress you can verify: support released at gates, against evidence, measured on one 100-point Institutional Score.", body)

# =================================================================== ABOUT ===
def about():
    team = [("governance", "Governance and compliance", "Constitutions, AGMs, registers and returns, done the lawful way."),
            ("members", "Community facilitation", "Facilitators who meet committees and members where they are, in their language."),
            ("finance", "Finance and land", "Budgets, controls, land use and asset registers that stand up to scrutiny."),
            ("platform", "Platform and data", "The system, its security and the training to use it on a phone.")]
    vals = [(NAVY, "Lawful first", "Every step follows the CPA Act and the CPA's own constitution."), (NAVY, "Proof over promises", "If it is not in the Master File, it does not count."),
            (GREEN, "The community decides", "We build capacity. Members and their committee hold the power."), (GOLD, "Practical and local", "Tools that work in the meeting hall and on a phone.")]
    ph = lambda s: f'<span class="ph">{s}</span>' if s.startswith("[") else s
    body = banner("About us", "Strong institutions for communities that own their land.", "Land reform gave communities title. CPA360 exists to help them hold it well: lawful, organised, productive and able to prove it.", deco=False,
                  right='<img class="big-mark" src="assets/site/mark.svg" alt="The CPA360 mark: a kraal ring with six fields rising inside it" width="220" height="220">') + f'''
<section class="section" aria-labelledby="h-mark"><div class="wrap">
  {head("Our mark", "The kraal, and the fields rising inside it", "The ring is the isibaya, the kraal, where a community gathers and decides together. Inside it, six fields rise like a hillside: land growing in value as the institution grows in strength.", "h-mark")}
  <ul class="grid g300" style="list-style:none;padding:0;margin:0;">{"".join(f'<li class="card" style="display:flex;gap:14px;"><span class="swatch" style="background:{c}" aria-hidden="true"></span><div><h3 class="serif" style="font-size:20px;">{t}</h3><p>{d}</p></div></li>' for c, t, d in [(NAVY, "Navy · Stabilise", "The first fields: getting lawful and in control."), (GREEN, "Green · Build", "The middle fields: systems that run, land that works."), (GOLD, "Gold · Sustain", "The highest fields: income and investment.")])}</ul>
</div></section>
<section class="section white" aria-labelledby="h-jv"><div class="wrap">
  {head("Who we are", "A joint venture of two partners", None, "h-jv")}
  <ul class="grid g300" style="list-style:none;padding:0;margin:0;">
    <li class="card tint"><p class="eyebrow" style="font-size:12px;margin-bottom:8px;">Non-profit partner</p><h3 class="serif">GAD Foundation NPC</h3><p>Leads the programme with CPAs: community engagement, committee training, the assessment and the gate reviews, so every step is grounded in the CPA Act and the community's own decisions.</p></li>
    <li class="card tint"><p class="eyebrow" style="font-size:12px;margin-bottom:8px;color:var(--navy);">Technology partner</p><h3 class="serif">Afribot Solutions (Pty) Ltd</h3><p>Builds and runs the CPA360 platform: secure hosting, role-based access, the CPA Master File and the Institutional Score, designed to work on a phone over a slow connection.</p></li>
  </ul>
</div></section>
<section class="section" aria-labelledby="h-val"><div class="wrap">
  <h2 id="h-val" style="margin-bottom:28px;">What we stand by</h2>
  <div class="values">{"".join(f'<div style="border-top-color:{c}"><h3>{t}</h3><p>{d}</p></div>' for c, t, d in vals)}</div>
  <h2 style="margin:72px 0 12px;" id="h-team">The people behind CPA360</h2>
  <p class="lead" style="margin:0 0 28px;">A small team that combines community work, governance, finance and technology. Every CPA works with the same people from assessment to the last gate.</p>
  <ul class="grid" style="list-style:none;padding:0;margin:0;" aria-labelledby="h-team">{"".join(f'<li class="card"><span class="ic tint" style="margin-bottom:16px;">{icon(i)}</span><h3>{n}</h3><p>{r}</p></li>' for i, n, r in team)}</ul>
</div></section>''' + cta_band("Talk to us about your CPA.", f'Call Mongezi Mlambo on <a href="{TEL}">{PHONE}</a>.')
    page("about.html", "about", "About us · CPA360", "CPA360 is a joint venture of GAD Foundation NPC and Afribot Solutions (Pty) Ltd, building strong institutions for communities that own their land.", body)

# =================================================================== RESOURCES ===
TOOLKIT = [  # (category, type, title, line, unused) — the documents themselves are in the platform, for onboarded CPAs only
    ("Governance", "Checklist", "AGM preparation checklist", "Notice, agenda, quorum, voting and minutes, step by step.", ""),
    ("Governance", "Template", "Monthly committee meeting pack", "Agenda, minutes and resolutions register in one pack.", ""),
    ("Governance", "Form", "Conflict of interest declaration", "For committee members to declare and record interests.", ""),
    ("Members", "Template", "Household verification register", "Record and confirm members household by household.", ""),
    ("Members", "Guide", "Handling beneficiary disputes", "A fair, recorded process from complaint to decision.", ""),
    ("Finance", "Template", "Simple annual budget", "Income, costs and reserves on one page.", ""),
    ("Finance", "Template", "Delegation of authority", "Who may approve what, and up to what amount.", ""),
    ("Land", "Template", "Land allocation register", "Who uses which parcel, for what, and on what terms.", ""),
]
FAQ = [
    ("Does CPA360 manage my CPA?", "No. Your elected committee stays in charge and makes the decisions. CPA360 assesses, trains and sets up the systems so the committee can run the CPA well."),
    ("What is the free assessment?", "We meet your committee, look at your constitution, member register, minutes, finances and land records, and give you a baseline Institutional Score with a clear first step. It costs the CPA nothing."),
    ("What is the Institutional Score?", "One number out of 100 that shows how strong your CPA is as an institution. It covers nine areas, such as governance, finance, members and land, and every point is backed by a document in the CPA Master File."),
    ("Does CPA360 provide funding?", "No. CPA360 does not provide funding or guarantee financial returns. We help your CPA become organised and able to show evidence, which is what funders and partners look for."),
    ("How long does it take?", 'It depends on where your CPA starts. Each stage ends when the committee shows the evidence for its gate. The assessment takes a few weeks; Recover and Stabilise usually run over several months, depending on how many records need to be rebuilt.'),
    ("Can we get the toolkit?", "Yes, once your CPA is onboarded. The checklists, templates and registers are in your CPA360 workspace, ready to print or fill in on the platform."),
    ("Who sees our information?", "Your CPA owns its records. Access on the platform is set by role, and personal information is handled under POPIA. Funders and the Department only see what the CPA agrees to share, such as the Score and its evidence."),
    ("What does it cost?", 'The first assessment conversation is free. Fees for the next stages are agreed after the assessment, based on the CPA’s size and stage. Often a funder or the Department covers the cost.'),
    ("Do we need computers?", 'No. The platform works on an ordinary smartphone over a slow connection, and every form has a paper version. Training is included.'),
]
def strip_tags(s):
    import re
    return re.sub(r"<[^>]+>", "", s)

def resources():
    published = TOOLKIT
    cat_col = {"Governance": "var(--navy)", "Members": "var(--navy)", "Finance": "var(--green-text)", "Land": "var(--gold-text)"}
    if published:
        cards = "".join(f'<li class="card tool" data-cat="{c}"><p class="meta"><b style="color:{cat_col[c]}">{c}</b><span class="muted">{ty}</span></p><h3>{t}</h3><p>{d}</p><a href="app.html" data-signin-tool>{icon("security")}In the platform<span class="sr-only">: {t}</span></a></li>' for c, ty, t, d, f in published)
        tk = f'''<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-bottom:24px;"><h2 id="h-tk">The toolkit</h2>
          <div class="chips" role="group" aria-label="Filter the toolkit">{"".join(f'<button class="chip" type="button" data-filter="{x}" aria-pressed="{str(x == "All").lower()}">{x}</button>' for x in ["All", "Governance", "Members", "Finance", "Land"])}</div></div>
          <ul class="grid" style="list-style:none;padding:0;margin:0;">{cards}</ul>
          <div class="teaser" style="margin-top:32px;background:var(--navy-tint);"><div><h3 class="serif">For onboarded CPAs</h3><p style="margin:8px 0 0;font-size:16px;">The full toolkit, with every checklist, template and register, is part of the platform. Committees download and print it from their CPA360 workspace once their CPA is onboarded.</p></div>
            <div class="btn-row" style="margin:0;"><a class="btn btn-primary" href="app.html" data-signin>Sign in</a><a class="btn btn-secondary" href="contact.html">Get onboarded</a></div></div>'''
    else:
        tk = f'''<h2 id="h-tk" style="margin-bottom:16px;">The toolkit</h2>
          <div class="card" style="max-width:760px;"><p style="margin:0;font-size:17px;">The toolkit checklists and templates are being finalised: AGM preparation, monthly meeting packs, conflict of interest declarations, household verification, disputes, budgets, delegations of authority and land allocation. They will appear here as PDFs once they are published.</p>
          <p style="margin-top:14px;"><a class="link-cta" href="contact.html?i=question">Ask us for a copy now →</a></p></div>'''
    faq = "".join(f'<h3><button type="button" aria-expanded="{str(i == 0).lower()}" aria-controls="faq-{i}" id="faq-q{i}">{q}{icon("chevron")}</button></h3><div class="ans" id="faq-{i}" role="region" aria-labelledby="faq-q{i}"{"" if i == 0 else " hidden"}><p>{a}</p></div>' for i, (q, a) in enumerate(FAQ))
    ld = {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": strip_tags(a)}} for q, a in FAQ]}
    body = banner("Resources", "Tools for CPA committees", "Checklists, templates and registers from the CPA360 toolkit, available to every onboarded CPA. They work on paper and on the platform.") + f'''
<section class="section" aria-labelledby="h-tk"><div class="wrap">{tk}</div></section>
<section class="section white" aria-labelledby="h-faq" id="faq"><div class="wrap"><div class="faq">
  <h2 id="h-faq" style="margin-bottom:24px;">Frequently asked questions</h2>
  {faq}
  <p class="muted" style="margin-top:20px;">Still have a question? <a href="contact.html?i=question">Contact us</a> or call <a href="{TEL}">{PHONE}</a>.</p>
</div></div></section>''' + cta_band("Tools help. A plan helps more.", "A free assessment tells you which tools your CPA needs first, and is the first step to getting onboarded.")
    page("resources.html", "resources", "Resources and FAQ · CPA360", "Free checklists and templates for CPA committees, and answers to common questions about CPA360, the free assessment and the Institutional Score.", body, ld)

# =================================================================== CONTACT ===
def contact():
    intents = [("assessment", "Book a free assessment"), ("demo", "See a platform demo"), ("funder_brief", "Get the funder brief"), ("question", "Ask a question")]
    roles = ["Committee member", "Chairperson", "Secretary", "Treasurer", "CPA member", "CPA administrator", "Government official", "Funder or partner", "Other"]
    provs = ["Eastern Cape", "Free State", "Gauteng", "KwaZulu-Natal", "Limpopo", "Mpumalanga", "North West", "Northern Cape", "Western Cape"]
    def fld(name, label, typ="text", opt=False, auto="", full=False, req=False):
        o = ' <span class="opt">(optional)</span>' if opt else ""
        a = f' autocomplete="{auto}"' if auto else ""
        r = ' required aria-required="true"' if req else ""
        extra = ' inputmode="tel"' if typ == "tel" else ""
        return f'<div class="field{" full" if full else ""}"><label for="f-{name}">{label}{o}</label><input id="f-{name}" name="{name}" type="{typ}"{a}{r}{extra} aria-describedby="err-{name}"><p class="err" id="err-{name}" aria-live="polite"></p></div>'
    def sel(name, label, opts, auto=""):
        a = f' autocomplete="{auto}"' if auto else ""
        return f'<div class="field"><label for="f-{name}">{label}</label><select id="f-{name}" name="{name}"{a}><option value="">Choose…</option>{"".join(f"<option>{x}</option>" for x in opts)}</select></div>'
    form = f'''<div class="form-card">
  <form id="contact-form" novalidate aria-labelledby="h-form">
    <h2 id="h-form" class="serif" style="font-size:28px;margin-bottom:18px;">Your details</h2>
    <fieldset><legend>I would like to</legend><div class="radios">{"".join(f'<label class="radio-card"><input type="radio" name="intent" value="{v}"{" checked" if i == 0 else ""}>{t}</label>' for i, (v, t) in enumerate(intents))}</div></fieldset>
    <div class="fields">
      {fld("contact_name", "Full name", auto="name", req=True)}
      {fld("phone", "Phone or WhatsApp", "tel", auto="tel", req=True)}
      {fld("email", "Email", "email", opt=True, auto="email")}
      {sel("role", "Your role", roles, "organization-title")}
      {fld("cpa_name", "CPA name", auto="organization")}
      {sel("province", "Province", provs, "address-level1")}
      <div class="field full"><label for="f-message">What is happening in your CPA? <span class="opt">(optional)</span></label><textarea id="f-message" name="message" maxlength="3000"></textarea></div>
    </div>
    <div class="hp-field" aria-hidden="true"><label for="f-website">Website</label><input id="f-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
    <label class="consent"><input type="checkbox" name="consent" id="f-consent" aria-describedby="err-consent" required aria-required="true"><span>I agree that CPA360 may use these details to contact me about my request, as set out in the <a href="privacy.html">privacy notice</a>. We do not share your details or use them for anything else.</span></label>
    <p class="err" id="err-consent" aria-live="polite"></p>
    <button class="btn btn-primary" id="send-btn" type="submit">Send my request</button>
    <p class="err" id="form-status" role="status" aria-live="polite"></p>
    <p class="muted" style="text-align:center;margin:12px 0 0;">Or call <a href="{TEL}">{PHONE}</a> during office hours.</p>
  </form>
  <div class="form-done" id="form-done" hidden>
    <h2 tabindex="-1">Thank you.</h2>
    <p style="font-size:18px;">We will call you on <b id="done-phone"></b> within two working days.</p>
    <p class="muted">If you need us sooner, call or WhatsApp Mongezi on <a href="{TEL}">{PHONE}</a>.</p>
  </div>
</div>'''
    steps = [(NAVY, "We call you back.", "A short call to understand your CPA and who should be in the room."), (GREEN, "We meet your committee.", "We look at your constitution, registers, minutes and finances together."), ("#8A5A0B", "You get your baseline.", "An Institutional Score and a clear first step, free of charge.")]
    intro = f'''{crumbs("Contact")}<h1 style="font-size:clamp(36px,4.4vw,58px);">Book a free assessment</h1>
    <p class="lead">Tell us about your CPA. We will call you back within two working days to arrange a first meeting with your committee.</p>'''
    info = f'''<div><div class="card talk" style="margin-top:24px;"><p class="small-label">Prefer to talk?</p><p style="font:400 22px/1.2 var(--serif);color:var(--ink);margin:6px 0 10px;">Mongezi Mlambo</p>
      <a href="{TEL}">{icon("contact")}{PHONE}</a><a href="{WA}" style="color:var(--green-text);" rel="noopener">{icon("chat")}WhatsApp us</a><a href="mailto:{MAIL}">{icon("mail")}{MAIL}</a></div>
    <h2 style="font-size:26px;margin:36px 0 0;">What happens next</h2>
    <ol class="steps">{"".join(f'<li><i style="background:{c}" aria-hidden="true">{i + 1}</i><span><b style="color:var(--ink)">{t}</b> {d}</span></li>' for i, (c, t, d) in enumerate(steps))}</ol></div>'''
    body = f'''<section class="section flush" style="padding-top:clamp(36px,5vw,64px);"><div class="wrap"><div class="contact-grid">
  <div class="intro-col">{intro}</div><div class="form-col">{form}</div><div class="info-col">{info}</div>
</div></div></section>'''
    page("contact.html", "contact", "Book a free assessment · CPA360", "Book a free CPA360 assessment, a platform demo or the funder brief. Call or WhatsApp 079 552 4163, or send your details and we will call you back.", body)

# =================================================================== PRIVACY / TERMS ===
def privacy():
    body = banner("Privacy notice", "Privacy notice (POPIA)", "How CPA360 handles the personal information you give us on this website.", deco=False) + f'''
<section class="section"><div class="wrap prose">
  <h2>Who we are</h2><p>CPA360 is a joint venture of GAD Foundation NPC and Afribot Solutions (Pty) Ltd. We are the responsible party for the information you send through this website.</p>
  <h2>What we collect</h2><p>When you use the contact form we collect your name, phone or WhatsApp number, and, if you give them, your e-mail address, your role, your CPA's name, its province and your message. We also record the date and time you gave consent.</p>
  <h2>Why we collect it</h2><p>Only to contact you about your request: a free assessment, a demonstration, the funder brief or your question. We do not sell your information, share it with others or use it for marketing you did not ask for.</p>
  <h2>How long we keep it</h2><p>We keep your details for as long as we need them to deal with your request, and for no longer than two years after our last contact, unless the law requires us to keep them longer. If your CPA becomes a CPA360 client, its records are kept under its own agreement.</p>
  <h2>Your rights</h2><p>You may ask to see the information we hold about you, ask us to correct or delete it, or object to how we use it. Contact our Information Officer below.</p>
  <h2>Information Officer</h2><p>Mongezi Mlambo · <a href="mailto:{MAIL}">{MAIL}</a> · <a href="{TEL}">{PHONE}</a></p>
  <h2>Complaints</h2><p>If you are not satisfied with how we handle your information, you may complain to the Information Regulator (South Africa) at <a href="https://inforegulator.org.za" rel="noopener">inforegulator.org.za</a>.</p>
  <h2>Cookies</h2><p>This website does not use advertising or tracking cookies. The sign-in page of the platform stores what it needs to keep you signed in on your own device.</p>
</div></section>'''
    page("privacy.html", "", "Privacy notice · CPA360", "How CPA360 collects, uses and protects the personal information you share on this website, and your rights under POPIA.", body)

def terms():
    body = banner("Terms of use", "Terms of use", "The basic terms for using this website.", deco=False) + f'''
<section class="section"><div class="wrap prose">
  <h2>About this website</h2><p>This website gives general information about CPA360, a governance programme and platform for Communal Property Associations, run by GAD Foundation NPC and Afribot Solutions (Pty) Ltd.</p>
  <h2>No advice or guarantee</h2><p>The information here is general and is not legal or financial advice. CPA360 does not manage your CPA, guarantee financial returns or provide funding. Figures marked "illustrative" are examples only.</p>
  <h2>Toolkit documents</h2><p>The CPA360 toolkit is available to onboarded CPAs through the platform. An onboarded CPA may use, print and copy the documents for its own work. They may not be sold or republished.</p>
  <h2>The platform</h2><p>Use of the CPA360 platform by a CPA is covered by the agreement between that CPA and CPA360, not by these website terms.</p>
  <h2>Contact</h2><p><a href="mailto:{MAIL}">{MAIL}</a> · <a href="{TEL}">{PHONE}</a></p>
</div></section>'''
    page("terms.html", "", "Terms of use · CPA360", "The terms for using the CPA360 website and its toolkit documents.", body)

for f in (home, approach, platform, funders, about, resources, contact, privacy, terms):
    f()
# sitemap of the public pages (the platform's own pages carry noindex and are left out).
# No robots.txt: crawlers only read it at the domain root, not inside /cpa360-platform/.
import datetime
today = datetime.date.today().isoformat()
urls = ["", "approach.html", "platform.html", "funders.html", "about.html", "resources.html", "contact.html", "privacy.html", "terms.html"]
with open(os.path.join(OUT, "sitemap.xml"), "w") as f:
    f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
            + "".join(f"  <url><loc>{SITE_URL}{u}</loc><lastmod>{today}</lastmod></url>\n" for u in urls) + "</urlset>\n")
print("built")
