#!/usr/bin/env python3
"""Builds alerts/, alerts/manage/ and guides/ for the reselling hub draft. Local only."""
import json, os, re
from build_common import *
e = html.escape

SOON = '''<div class="notice" id="alerts-soon" hidden><strong>Alerts launching soon.</strong> Sign-ups aren't open yet, so this form is turned off and nothing is sent or stored. Check back later.</div>'''
PRIVACY = '''<div class="privacy"><strong>Your privacy</strong><ul>
<li>We never sell, rent or share your email address or settings.</li>
<li>You only get the alert types you choose, at the frequency you choose. No newsletter unless you pick one.</li>
<li>We use double opt-in: nothing is sent until you click the confirmation link in your email.</li>
<li>If you enter a ZIP code, we look up its map location and keep only the ZIP and that location. If you type a street address, it is used once to find the location and is not stored.</li>
<li>Edit or delete everything anytime from <a href="{manage}">Manage alerts</a> with a sign-in link sent to your email, or use the unsubscribe link in any alert.</li>
</ul></div>'''

def house_options():
    return '<option value="" disabled>Loading auction houses…</option>'

radii = '<option value="10">10 miles</option><option value="25" selected>25 miles</option><option value="50">50 miles</option><option value="100">100 miles</option><option value="250">250 miles</option><option value="anywhere">Anywhere</option>'

NO_EMPTY = """<div class="notice alert-note"><strong>No change, no email.</strong> We never send empty 'nothing new' emails. Want only change alerts? Leave the weekly digest unchecked.</div>"""
NO_EMPTY = re.sub(r"<strong>(.*?)</strong>", r"\1", NO_EMPTY)
NO_EMPTY = """<div class="notice alert-note"><strong>No change, no email. We never send empty 'nothing new' emails. Want only change alerts? Leave the weekly digest unchecked.</strong></div>"""
COMBINE = """<p class="combine-note">Followed houses are always included, even outside your radius. Your area decides which other houses count, including new ones.</p>"""
AREA_HINT = """<p class="hint">If you set both a radius and specific states, a house must match both. If you don't follow any houses and don't set an area, you'll get the alerts you choose for every house in the directory. If you follow houses and don't set an area (and leave all three states checked), you'll get alerts only for the houses you follow.</p>"""

DESCRIPTIONS = [
 ("premium", "When a house's buyer's premium or fees change and we've verified it: old → new, date, source link."),
 ("new", "When we add a new auction house inside your area."),
 ("digest", "Every week, the next two weeks of auctions from your houses: dates, preview, pickup, premium, catalog link."),
 ("onetime", "Daily sweep of one-time auctions in WA, OR and ID from HiBid state listings plus curated PNW liquidators (Grafe Auction, James G. Murphy Co.), By default, this includes only sellers that aren't among the regular houses in our 40-house directory. Check the box below to also include regular sales from all houses in your area. Scoped to your ZIP + radius, or your selected states if no radius is set. Instant users get one aggregated daily email; digest users see a section on Mondays plus a single 'closing soon' email for matches ending within 7 days."),
 ("content", "When we publish a new tool or guide on this site: the title and a link to it. These are not limited to your area or followed houses."),
]

def alert_types(manage=False):
    if manage:
        inputs = [("m-premium_changes", "", "Buyer's premium or fee changes", False),
                  ("m-new_houses", "", "New auction houses in my area", False),
                  ("m-weekly_digest", "", "Weekly upcoming-auctions digest", False),
                  ("m-onetime_nearby", "", "One-time auctions near me", False),
                  ("m-new_content", "", "New tools and guides", False)]
    else:
        inputs = [("a-prem", "alert_premium_changes", "Buyer's premium or fee changes", True),
                  ("a-new", "alert_new_houses", "New auction houses in my area", True),
                  ("a-dig", "alert_weekly_digest", "Weekly upcoming-auctions digest", False),
                  ("a-onetime", "alert_onetime_nearby", "One-time auctions near me (off by default)", False),
                  ("a-content", "alert_new_content", "New tools and guides (off by default)", False)]
    out = ""
    for (iid, name, label, on), (key, description) in zip(inputs, DESCRIPTIONS):
        nm = f' name="{name}"' if name else ""
        ck = " checked" if on else ""
        out += (f'<div class="alert-type"><div class="check"><input type="checkbox" id="{iid}"{nm}{ck} aria-describedby="{iid}-desc">'
                f'<label for="{iid}" style="margin:0">{label}</label></div><p class="hint alert-desc" id="{iid}-desc">{e(description)}</p>')
        if key == "new":
            wid = "m-new-house-warning" if manage else "new-house-warning"
            out += f'<p class="notice alert-warning" id="{wid}" role="status" hidden></p>'

        if key == "onetime":
            pre = "m-ot-" if manage else "ot-"
            kw_id = "m-onetime_keywords" if manage else "onetime_keywords"
            kw_name = "" if manage else ' name="onetime_keywords"'
            tname = "" if manage else ' name="onetime_types"'
            panel_id = "m-onetime-opts" if manage else "onetime-opts"
            ot_types = [
                ("estate", "Estate sales"),
                ("liquidation", "Business closures & liquidations"),
                ("vehicles_equipment", "Vehicles & equipment"),
                ("restaurant", "Restaurant & bakery"),
                ("tools", "Tools & shop"),
                ("other", "Other"),
            ]
            checks = "".join(
                f'<label style="display:inline-flex;align-items:center;gap:6px;margin:4px 14px 4px 0;font-weight:400"><input type="checkbox" id="{pre}{k}"{tname} value="{k}"> {e(lbl)}</label>'
                for k, lbl in ot_types
            )
            regular_id = "m-onetime_include_regular" if manage else "onetime_include_regular"
            regular_name = "" if manage else ' name="onetime_include_regular"'
            out += (
                f'<div id="{panel_id}" style="margin:8px 0 4px 24px;padding:10px 12px;background:#f4f7fc;border-radius:8px" hidden>'
                f'<div class="check" style="margin-bottom:10px"><input type="checkbox" id="{regular_id}"{regular_name}>'
                f'<label for="{regular_id}" style="margin:0">Also include regular sales from all houses in my area</label></div>'
                f'<p class="hint" style="margin:0 0 6px"><strong>Optional filters</strong> (leave blank to get all types in your area):</p>'
                f'<div>{checks}</div>'
                f'<label for="{kw_id}" style="margin-top:8px">Optional keywords (comma-separated, e.g. bakery, cnc, forklift)</label>'
                f'<input type="text" id="{kw_id}"{kw_name} placeholder="Leave blank for all auctions in your area">'
                f'</div>'
            )
        out += "</div>"
    return out

FREQ = """<ul class="freq-help">
<li><strong>Instant:</strong> at most one aggregated email per day (around 5:30 AM PT) bundling all new matches.</li>
<li><strong>Weekly:</strong> one email a week with that week's changes bundled together.</li>
<li><strong>Monthly:</strong> one email a month with that month's changes bundled together.</li>
<li>The upcoming-auctions digest is always weekly, whatever frequency you choose.</li>
</ul>"""

def summary(manage=False):
    pre = "m-" if manage else ""
    return (f'<div class="alert-summary"><h2>Here\'s what you\'ll get</h2><p id="{pre}summary-text" aria-live="polite"></p>'
            f'<p class="notice alert-warning" id="{pre}summary-warning" hidden></p>'
            '<p class="hint">No change, no email.</p><noscript><p>Turn on JavaScript to see a summary of your choices.</p></noscript></div>')

title = "Auction House Alerts: Buyer's Premium Changes & Upcoming Auctions"
desc = "Opt-in alerts for Pacific Northwest resellers: choose auction houses, a ZIP and radius, and which updates you want, like buyer's premium changes or a weekly upcoming-auctions list."
body = f'''<section><div class="wrap">
<p>Get updates only about what you care about. Follow specific auction houses, or set a ZIP code and radius, and choose which alerts you want and how often. This is a tool you control, not a newsletter.</p>
{SOON}
{NO_EMPTY}
<form class="alert-form" id="alert-form" action="#" method="post" novalidate>
<div class="selected-houses" id="selected-houses" aria-labelledby="selected-houses-title" role="region" hidden>
<h2 id="selected-houses-title">Houses you'll follow</h2>
<ul id="selected-house-chips"></ul>
<p class="hint"><a href="../auction-houses/">Find more auction houses</a></p>
<p class="follow-sr" id="chips-status" role="status" aria-live="polite"></p>
</div>
<fieldset><legend>1. Your email</legend>
<label for="email">Email address (required)</label>
<input type="email" id="email" name="email" autocomplete="email" required>
<div style="position:absolute;left:-9999px" aria-hidden="true"><label for="website">Leave blank</label><input type="text" id="website" name="website" tabindex="-1" autocomplete="off"></div>
</fieldset>
<fieldset><legend>2. Your area (optional)</legend>
<div class="two"><div><label for="location">ZIP code or address</label><input type="text" id="location" name="location" maxlength="200" autocomplete="postal-code" placeholder="e.g. 98402 or a street address"></div>
<div><label for="radius">Radius</label><select id="radius" name="radius">{radii}</select></div></div>
<p class="hint">Used to find auction houses near you. We keep only the ZIP code and its map location, not a street address.</p>
<p style="margin:12px 0 4px;font-weight:600">States</p>
<div class="check"><input type="checkbox" id="st-WA" name="states" value="WA" checked><label for="st-WA" style="margin:0">Washington</label></div>
<div class="check"><input type="checkbox" id="st-OR" name="states" value="OR" checked><label for="st-OR" style="margin:0">Oregon</label></div>
<div class="check"><input type="checkbox" id="st-ID" name="states" value="ID" checked><label for="st-ID" style="margin:0">Idaho</label></div>
{AREA_HINT}
</fieldset>
<fieldset><legend>3. Auction houses to follow (optional)</legend>
{COMBINE}
<p class="hint" id="prefill-note" hidden></p>
<label for="houses">Choose one or more (hold Ctrl or Cmd to pick several)</label>
<select id="houses" name="houses" multiple size="10">{house_options()}</select>
<p class="hint">Leave empty to get alerts for every auction house in your area, or every house in the directory if you set no area. Browse them in the <a href="../auction-houses/">Directory</a> or on the <a href="../auction-houses/#map-wrap">Map</a>.</p>
</fieldset>
<fieldset><legend>4. What to alert me about</legend>
{alert_types()}
</fieldset>
<fieldset><legend>5. How often</legend>
<label for="frequency">Frequency</label>
<select id="frequency" name="frequency"><option value="instant">Instant (as changes are verified)</option><option value="weekly" selected>Weekly</option><option value="monthly">Monthly</option></select>
{FREQ}
</fieldset>
<div class="check"><input type="checkbox" id="consent" name="consent" required><label for="consent" style="margin:0">Yes, send me the alerts I selected. I can change or cancel them anytime.</label></div>
{PRIVACY.format(manage="manage/")}
{summary()}
<button class="btn" type="submit" disabled style="margin-top:16px">Sign up for alerts</button>
<p class="notice" id="alert-status" role="status" hidden></p>
<noscript><p class="notice">The alerts form needs JavaScript. Alerts are launching soon.</p></noscript>
</form>
<p style="margin-top:18px">Already signed up? <a href="manage/">Manage alerts</a>.</p>
<section id="onetime-this-week" style="margin-top:28px;padding-top:20px;border-top:1px solid #dbe2ee" hidden>
<h2>One-time auctions across the PNW this week</h2>
<p class="hint">Updated daily at 5 AM PT from HiBid WA/OR/ID state listings, Grafe Auction and James G. Murphy Co. Sign up above to get email alerts filtered to your radius or keywords.</p>
<div style="margin:8px 0 12px;display:flex;gap:8px;flex-wrap:wrap" id="ot-state-filter">
  <button type="button" class="btn" data-st="ALL" style="padding:6px 12px;font-size:.88rem">All PNW</button>
  <button type="button" class="btn" data-st="WA" style="padding:6px 12px;font-size:.88rem;background:#eef2f9;color:var(--navy)">WA</button>
  <button type="button" class="btn" data-st="OR" style="padding:6px 12px;font-size:.88rem;background:#eef2f9;color:var(--navy)">OR</button>
  <button type="button" class="btn" data-st="ID" style="padding:6px 12px;font-size:.88rem;background:#eef2f9;color:var(--navy)">ID</button>
</div>
<ul id="ot-week-list" style="padding-left:18px"></ul>
</section>
</div></section>'''
page("alerts/index.html", title, desc, body,
     [webpage("alerts/", title, desc), crumbs("alerts/","Alerts")],
     hero=("Auction house alerts", "Choose the auction houses, area and updates you care about. Change or cancel anytime."),
     extra_js='<script src="../data/alerts-config.js"></script><script src="../assets/alerts-summary.js"></script>\n<script src="../assets/alerts.js"></script>')

title = "Manage Your Auction House Alerts"
desc = "Edit or delete your Pacific Northwest auction house alerts with a sign-in link sent to your email. Change alert types, area, followed houses or frequency, or unsubscribe."
def mchecks():
    out = ""
    for s in ["WA","OR","ID"]:
        out += f'<div class="check"><input type="checkbox" id="m-st-{s}"><label for="m-st-{s}" style="margin:0">{ {"WA":"Washington","OR":"Oregon","ID":"Idaho"}[s] }</label></div>'
    return out
body = f'''<section><div class="wrap">
{SOON}
{NO_EMPTY}
<div id="manage-login" class="alert-form">
<h2 style="margin-top:0">Sign in to manage your alerts</h2>
<p>Enter the email you signed up with and we'll send you a sign-in link. No password needed.</p>
<form id="manage-login-form" action="#" method="post">
<label for="manage-email">Email address</label>
<input type="email" id="manage-email" autocomplete="email">
<p style="margin-top:14px"><button class="btn" type="submit" disabled>Email me a sign-in link</button></p>
</form>
</div>
<details class="alert-form" style="margin-top:18px"><summary>What each alert includes</summary>
{COMBINE}{AREA_HINT}
<ul>{''.join(f'<li><strong>{t}:</strong> {e(d)}</li>' for t, (_, d) in zip(["Buyer's premium or fee changes", "New auction houses in my area", "Weekly upcoming-auctions digest", "New tools and guides"], DESCRIPTIONS))}</ul>
{FREQ}
</details>
<form id="manage-editor" class="alert-form" action="#" method="post" hidden>
<h2 style="margin-top:0">Your alert settings</h2>
<p>Signed in as <strong id="m-email"></strong></p>
{NO_EMPTY}
<fieldset><legend>Your area</legend>
<div class="two"><div><label for="m-zip">ZIP code</label><input type="text" id="m-zip" inputmode="numeric" maxlength="5"></div>
<div><label for="m-radius">Radius</label><select id="m-radius">{radii}</select></div></div>
<p style="margin:12px 0 4px;font-weight:600">States</p>{mchecks()}
{AREA_HINT}
</fieldset>
<fieldset><legend>Auction houses you follow</legend>
{COMBINE}
<p id="m-houses" class="hint"></p>
</fieldset>
<fieldset><legend>What to alert me about</legend>
{alert_types(True)}
</fieldset>
<fieldset><legend>How often</legend>
<label for="m-frequency">Frequency</label>
<select id="m-frequency"><option value="instant">Instant</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select>
{FREQ}
</fieldset>
{summary(True)}
<button class="btn" type="submit" style="margin-top:16px">Save changes</button>
<p style="margin-top:18px"><button class="btn" type="button" id="m-delete" style="background:var(--red)">Delete my email and all settings</button></p>
</form>
<p class="notice" id="manage-status" role="status" hidden></p>
{PRIVACY.format(manage="./")}
<p><a href="../">Back to Alerts</a></p>
</div></section>'''
page("alerts/manage/index.html", title, desc, body,
     [webpage("alerts/manage/", title, desc), crumbs("alerts/manage/","Manage alerts")],
     hero=("Manage your alerts", "Edit your settings or delete everything with a sign-in link sent to your email."),
     extra_js='<script src="../../data/alerts-config.js"></script><script src="../../assets/alerts-summary.js"></script>\n<script src="../../assets/alerts-manage.js"></script>')

title = "Reseller Guides: Glossary, Sales Tax, Shipping & Pricing Research"
desc = "Guides for Pacific Northwest resellers: an auction and reselling glossary, the WA, OR and ID reseller permit and sales tax guide, a shipping and packing guide, and pricing research."
gcards = [
 ("glossary/", "Auction &amp; reselling glossary", "Plain-English definitions of buyer's premium, reserve, soft close, COGS, comps, sell-through rate and more."),
 ("sales-tax-guide/", "Reseller permit &amp; sales tax guide", "Washington reseller permits and B&amp;O tax, Oregon's lack of sales tax, and Idaho seller's permits, with official sources."),
 ("shipping-guide/", "Shipping &amp; packing guide", "USPS Ground Advantage, UPS, FedEx, eBay labels, Pirate Ship, dimensional weight and supplies."),
 ("pricing-research/", "Pricing research &amp; comps", "How to check sold prices with eBay sold listings, Product Research (Terapeak), WorthPoint, Google Lens and Facebook Marketplace."),
]
body = '<section><div class="wrap"><div class="hub-grid">' + "".join(
 f'<article class="hub-card"><h3><a href="../{h}">{t}</a></h3><p>{d}</p><a href="../{h}">Open &rarr;</a></article>' for h,t,d in gcards) + '</div></div></section>'
page("guides/index.html", title, desc, body, [webpage("guides/", title, desc, "CollectionPage"), crumbs("guides/","Guides")],
     hero=("Reseller guides", "Plain-English guides on auction terms, sales tax, shipping and pricing research."))
from build_alert_status import build_status_pages
build_status_pages()
print("alerts + guides built")
