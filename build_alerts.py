#!/usr/bin/env python3
"""Builds the unified account-first /alerts/ page, /alerts/manage/ redirect, /guides/, and alert status pages."""
import json, os
from build_common import ROOT, page, webpage, crumbs, e, GUIDES

houses = json.load(open(os.path.join(ROOT, "data", "auction-houses.json")))["houses"]

NO_EMPTY = '<p class="notice"><strong>No change, no email.</strong> You only get an email when there is a verified change or auction matching your settings.</p>'

PRIVACY = """<div class="privacy">
<strong>Privacy &amp; what we never do</strong>
<ul>
<li>We only email you about the alerts you turn on.</li>
<li>We never sell, rent or share your email address.</li>
<li>Your account uses a one-time sign-in link or <span data-ss-signin-code>6-digit code</span> &mdash; no password to remember, and your settings sync across all your devices.</li>
<li>Unsubscribe in one click from any email, or delete your email and all settings anytime on this page.</li>
</ul>
</div>"""

RADII = [("10", "10 miles"), ("25", "25 miles"), ("50", "50 miles"), ("100", "100 miles"), ("250", "250 miles"), ("anywhere", "Anywhere in WA, OR & ID")]
radii_html = "".join(f'<option value="{v}"{" selected" if v=="50" else ""}>{t}</option>' for v, t in RADII)

AREA_HINT = '<p class="hint">ZIP + radius and States narrow each other. Leave ZIP blank to watch whole states; uncheck states you don\'t want.</p>'
COMBINE = '<p class="hint">You always get alerts for every house you follow, plus any houses inside your area below.</p>'

DESCRIPTIONS = [
    ("Buyer's premium or fee changes", "premium_changes", "When a house's buyer's premium or fees change and we've verified it: old → new, date, source link."),
    ("New auction houses in my area", "new_houses", "When we add a new auction house inside your area."),
    ("Weekly upcoming-auctions digest", "weekly_digest", "Every Monday, the next two weeks of auctions from your followed houses and area: dates, premium, catalog link."),
    ("One-time auctions near me (off by default)", "onetime_nearby", "Daily sweep of one-time auctions in WA, OR and ID from HiBid state listings plus curated PNW liquidators (Grafe Auction, James G. Murphy Co.). By default, this includes only sellers that aren't among the regular houses in our 40-house directory. Check the box below to also include regular sales from all houses in your area."),
    ("New tools and guides (off by default)", "new_content", "When we publish a new tool or guide on this site: the title and a link to it."),
]

ONETIME_TYPES = [
    ("estate", "Estate sales"),
    ("liquidation", "Business closures &amp; liquidations"),
    ("vehicles_equipment", "Vehicles &amp; equipment"),
    ("restaurant", "Restaurant &amp; bakery"),
    ("tools", "Tools &amp; shop"),
    ("other", "Other"),
]

def alert_types_html():
    out = ""
    for label, key, desc in DESCRIPTIONS:
        fid = f"m-{key}"
        out += (
            f'<div class="alert-type"><div class="check">'
            f'<input type="checkbox" id="{fid}" aria-describedby="{fid}-desc">'
            f'<label for="{fid}" style="margin:0">{e(label)}</label></div>'
            f'<p class="hint alert-desc" id="{fid}-desc">{e(desc)}</p>'
        )
        if key == "new_houses":
            out += '<p class="notice alert-warning" id="m-new-house-warning" role="status" hidden></p>'
        if key == "onetime_nearby":
            checks = "".join(
                f'<label style="display:inline-flex;align-items:center;gap:6px;margin:4px 14px 4px 0;font-weight:400">'
                f'<input type="checkbox" id="m-ot-{v}" value="{v}"> {t}</label>'
                for v, t in ONETIME_TYPES
            )
            out += (
                '<div id="m-onetime-opts" style="margin:8px 0 4px 24px;padding:10px 12px;background:#f4f7fc;border-radius:8px" hidden>'
                '<div class="check" style="margin-bottom:10px">'
                '<input type="checkbox" id="m-onetime_include_regular">'
                '<label for="m-onetime_include_regular" style="margin:0">Also include regular sales from all houses in my area</label>'
                '</div>'
                '<p class="hint" style="margin:0 0 6px"><strong>Optional filters</strong> (leave blank to get all types in your area):</p>'
                f'<div>{checks}</div>'
                '<label for="m-onetime_keywords" style="margin-top:8px">Optional keywords (comma-separated, e.g. bakery, cnc, forklift)</label>'
                '<input type="text" id="m-onetime_keywords" placeholder="Leave blank for all auctions in your area">'
                '</div>'
            )
        out += "</div>"
    return out

FREQ = """<ul class="freq-help">
<li><strong>Instant:</strong> at most one aggregated email per day (around 5:30 AM PT) bundling all new matches.</li>
<li><strong>Weekly:</strong> one email a week (Mondays, 7 AM PT) with that week's changes bundled together.</li>
<li><strong>Monthly:</strong> one email a month (1st, 7:30 AM PT) with that month's changes bundled together.</li>
<li>The upcoming-auctions digest is always weekly, whatever frequency you choose.</li>
</ul>"""

def state_checks():
    return "".join(
        f'<div class="check"><input type="checkbox" id="m-st-{s}" checked>'
        f'<label for="m-st-{s}" style="margin:0">{ {"WA":"Washington","OR":"Oregon","ID":"Idaho"}[s] }</label></div>'
        for s in ["WA", "OR", "ID"]
    )

title = "Auction House Alerts: Follow Houses & Manage Your Settings"
desc = "Sign in with your email to follow Pacific Northwest auction houses and get alerts for buyer's premium changes, weekly upcoming auctions, and one-time auctions near you."
body = f'''<section><div class="wrap">
{NO_EMPTY}

<div id="alerts-signed-out" class="alert-form">
  <h2 style="margin-top:0">Follow auction houses &amp; get alerts</h2>
  <p><strong>Following a house turns on alerts for that house.</strong> Create a free passwordless account once, and your followed houses and alert settings sync across your phone and computers.</p>
  <ul>
    <li><strong>Buyer's premium &amp; fee changes:</strong> verified old &rarr; new fee updates at the houses you follow or in your area.</li>
    <li><strong>Weekly upcoming-auctions digest:</strong> every Monday, the next two weeks of catalogs from your houses.</li>
    <li><strong>New auction houses:</strong> when we add a new house in your ZIP radius or selected states.</li>
    <li><strong>One-time auctions near you (optional):</strong> daily sweep of estate sales, business liquidations, and equipment auctions from sellers outside our regular 40-house directory.</li>
  </ul>
  <p style="margin:18px 0 8px"><button type="button" class="btn" id="alerts-signin-btn">Sign in or create a free account</button></p>
  <p class="hint">We'll email you a one-time sign-in link and <span data-ss-signin-code>6-digit code</span>. No password needed, and no one can change settings for an email they haven't verified.</p>
</div>

<form id="alerts-editor" class="alert-form" action="#" method="post" novalidate hidden>
  <div class="account-bar">
    <span>Signed in as <strong id="m-email"></strong></span>
    <button type="button" class="ss-area-btn" id="m-signout">Sign out</button>
  </div>

  <fieldset><legend>1. Auction houses you follow</legend>
    {COMBINE}
    <div class="selected-houses" id="m-houses-chips" style="margin:10px 0">
      <ul id="m-houses-list"></ul>
      <p id="m-houses-empty" class="hint" style="margin:0">You aren't following specific houses yet. Add one below or click <strong>Follow</strong> on the <a href="../auction-houses/">Map &amp; Directory</a>.</p>
    </div>
    <div class="add-house-row">
      <select id="m-add-house" aria-label="Choose an auction house to follow"><option value="">Loading houses...</option></select>
      <button type="button" class="ss-area-btn ss-area-btn-primary" id="m-add-house-btn">Follow house</button>
    </div>
  </fieldset>

  <fieldset><legend>2. Your area (optional)</legend>
    <div class="two">
      <div><label for="m-zip">5-digit ZIP code</label><input type="text" id="m-zip" inputmode="numeric" maxlength="5" placeholder="e.g. 98405"></div>
      <div><label for="m-radius">Radius</label><select id="m-radius">{radii_html}</select></div>
    </div>
    <p style="margin:12px 0 4px;font-weight:600">States</p>
    {state_checks()}
    {AREA_HINT}
  </fieldset>

  <fieldset><legend>3. What to alert me about</legend>
    {alert_types_html()}
  </fieldset>

  <fieldset><legend>4. How often</legend>
    <label for="m-frequency">Frequency</label>
    <select id="m-frequency"><option value="instant">Instant (at most 1 email/day)</option><option value="weekly" selected>Weekly (Mondays)</option><option value="monthly">Monthly (1st of month)</option></select>
    {FREQ}
  </fieldset>

  <div class="alert-summary">
    <h2>Here's what you'll get</h2>
    <p id="m-summary-text" aria-live="polite"></p>
    <p class="notice alert-warning" id="m-summary-warning" hidden></p>
    <p class="hint">No change, no email.</p>
  </div>

  <p style="margin-top:16px"><button class="btn" type="submit" id="m-save-btn">Save alert settings</button></p>
  <p style="margin-top:20px"><button class="btn" type="button" id="m-delete" style="background:var(--red)">Delete my account &amp; all alert settings</button></p>
</form>

<p class="notice" id="alert-status" role="status" hidden></p>
{PRIVACY}

<section style="margin-top:28px;padding-top:20px;border-top:1px solid #dbe2ee">
  <h2>One-time auctions found across WA, OR &amp; ID</h2>
  <p class="hint">Updated daily at 5 AM PT from HiBid state listings, Grafe Auction and James G. Murphy Co. Showing sellers outside our regular 40-house directory. Sign in above to turn on email alerts for your area.</p>
  <div id="onetime-list"><p class="hint">Loading upcoming one-time auctions...</p></div>
</section>
</div></section>'''

page("alerts/index.html", title, desc, body,
     [webpage("alerts/", title, desc), crumbs("alerts/", "Alerts")],
     hero=("Auction house alerts", "Follow houses on the map or manage your alert settings from any device."),
     extra_js='<script defer src="../assets/alerts-summary.js"></script>\n<script defer src="../assets/alerts.js"></script>')

# /alerts/manage/ redirects seamlessly to /alerts/ (preserving query string and hash)
m_title = "Manage Your Auction House Alerts – Redirecting"
m_desc = "Manage your Pacific Northwest auction house alerts on ShippityShop. Redirecting to the unified Alerts page."
m_body = '''<section><div class="wrap">
<div class="callout">
  <h2>Redirecting to your alert settings&hellip;</h2>
  <p>Alert sign-up and settings are now in one place. <a href="../">Open My Alerts &rarr;</a></p>
</div>
</div></section>'''
m_head = '<meta name="robots" content="noindex, follow">\n<meta http-equiv="refresh" content="0;url=../">'
m_js = '<script>(function(){try{location.replace("../"+location.search+location.hash);}catch(e){}})();</script>'
page("alerts/manage/index.html", m_title, m_desc, m_body,
     [webpage("alerts/manage/", m_title, m_desc), crumbs("alerts/manage/", "Manage alerts")],
     hero=("Manage your alerts", "Redirecting to your unified Alerts page."),
     extra_js=m_js, extra_head=m_head)

# Guides index
g_title = "Reseller Guides: Glossary, Sales Tax, Shipping & Pricing Research"
g_desc = "Guides for Pacific Northwest resellers: an auction and reselling glossary, the WA, OR and ID reseller permit and sales tax guide, a shipping and packing guide, and pricing research."
gcards = [
 ("glossary/", "Auction &amp; reselling glossary", "Plain-English definitions of buyer's premium, reserve, soft close, COGS, comps, sell-through rate and more."),
 ("sales-tax-guide/", "Reseller permit &amp; sales tax guide", "Washington reseller permits and B&amp;O tax, Oregon's lack of sales tax, and Idaho seller's permits, with official sources."),
 ("shipping-guide/", "Shipping &amp; packing guide", "USPS Ground Advantage, UPS, FedEx, eBay labels, Pirate Ship, dimensional weight and supplies."),
 ("pricing-research/", "Pricing research &amp; comps", "How to check sold prices with eBay sold listings, Product Research (Terapeak), WorthPoint, Google Lens and Facebook Marketplace."),
]
g_body = '<section><div class="wrap"><div class="hub-grid">' + "".join(
 f'<article class="hub-card"><h3><a href="../{h}">{t}</a></h3><p>{d}</p><a href="../{h}">Open &rarr;</a></article>' for h,t,d in gcards) + '</div></div></section>'
page("guides/index.html", g_title, g_desc, g_body, [webpage("guides/", g_title, g_desc, "CollectionPage"), crumbs("guides/", "Guides")],
     hero=("Reseller guides", "Plain-English guides on auction terms, sales tax, shipping and pricing research."))

from build_alert_status import build_status_pages
build_status_pages()
print("alerts + manage redirect + guides + status pages built")
