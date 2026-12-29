#!/usr/bin/env python3
"""Home page: the auction house map and directory are the hero."""
import json, os, math, hashlib, base64, datetime as dt
from build_common import *

def build_home(data):
    H = data["houses"]
    today = dt.date.today().isoformat()
    upcoming = {}
    try:
        for a in json.load(open(os.path.join(ROOT, "data/upcoming.json"))).get("auctions", []):
            d = a.get("end_date")
            if d and d >= today and not a.get("summary_only"):
                upcoming.setdefault(a["house_id"], []).append(a)
        for v in upcoming.values():
            v.sort(key=lambda a: a["end_date"])
    except (OSError, ValueError):
        pass

    def short_premium(h):
        p = h.get("premium") or ""
        if not h.get("verified"):
            return "Unverified – check site"
        return p.split(";")[0].split(",")[0].split(" internet premium")[0].split(" per auction")[0].split(" on the current")[0].strip()

    def fmt(d):
        x = dt.date.fromisoformat(d)
        return x.strftime("%b ") + str(x.day)

    def j(x):
        return json.dumps(x, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")

    def sri(fn):
        return "sha384-" + base64.b64encode(hashlib.sha384(open(os.path.join(ROOT, "assets/leaflet", fn), "rb").read()).digest()).decode()

    # Starting list: two houses from each state, preferring those with a collected upcoming auction.
    featured = []
    for st in ("WA", "OR", "ID"):
        opts = [h for h in H if h["state"] == st and h.get("verified")]
        opts.sort(key=lambda h: h["id"] not in upcoming)
        featured += opts[:2]

    def item(h):
        nxt = upcoming.get(h["id"], [])
        next_html = ""
        if nxt:
            a = nxt[0]
            next_html = f'<a href="{e(a["catalog_url"])}" target="_blank" rel="nofollow noopener">Next auction: {fmt(a["end_date"])}</a>'
        return (f'<li class="home-house" data-house="{e(h["id"])}"><div class="home-house-body">'
                f'<h3><a href="auction-houses/#h{H.index(h)}">{e(h["name"])}</a></h3>'
                f'<p>{e(h["city"])}, {h["state"]}</p>'
                f'<p><strong>Premium:</strong> {e(short_premium(h))} &middot; {e(", ".join(h["platforms"]))}</p>'
                f'{("<p>"+next_html+"</p>") if next_html else ""}</div>'
                f'<a class="follow-link" href="alerts/?house={h["id"]}" data-follow="{e(h["id"])}" data-name="{e(h["name"])}">Follow<span class="follow-sr"> {e(h["name"])}</span></a></li>')

    map_data = [{k:h.get(k) for k in ["id","name","city","state","platforms","premium","verified","website","lat","lng","location_precision","street_address"]} for h in H]
    home_data = []
    for i,h in enumerate(H):
        home_data.append({"premium": short_premium(h)})

    title = "Every Pacific Northwest Auction House, with Buyer's Premiums, on One Map"
    desc = "Every Pacific Northwest auction house, with buyer's premiums, on one map. Free directory of 40+ WA, OR and ID auction houses; follow houses to get alerts."
    radii = "".join(f'<option value="{r}"{" selected" if r == 50 else ""}>{r} miles</option>' for r in (10,25,50,100,250)) + '<option value="anywhere">Anywhere</option>'

    assets = {"css": [[f"assets/leaflet/{f}", sri(f)] for f in ["leaflet.css","MarkerCluster.css","MarkerCluster.Default.css"]],
              "js": [[f"assets/leaflet/{f}", sri(f)] for f in ["leaflet.js","leaflet.markercluster.js"]] + [["assets/auction-map.js", ""]]}

    body = f'''<section class="home-hero"><div class="wrap">
<div class="home-intro">
<h1>Every Pacific Northwest auction house, with buyer's premiums, on one map</h1>
<p>Free directory of 40+ WA, OR and ID auction houses. Follow the ones you bid at and get alerts when fees change or auctions are coming up.</p>
</div>
<form class="home-search" id="home-search" action="auction-houses/" method="get" role="search" aria-label="Find nearby auction houses">
<div class="hs-where"><label for="home-where">ZIP code or city</label><input id="home-where" name="near" type="text" maxlength="80" autocomplete="postal-code" placeholder="e.g. 98402 or Tacoma"></div>
<div class="hs-radius"><label for="home-radius">Radius</label><select id="home-radius" name="radius">{radii}</select></div>
<button class="btn" type="submit">Find auction houses</button>
<button class="btn near-me" id="near-me" type="button" hidden>Near me</button>
</form>
<p class="home-msg" id="home-msg" role="status" aria-live="polite"></p>
<div class="home-tool">
<div class="map-wrap home-map" id="map-wrap" data-root="" data-home="1">
<div id="auction-map" role="region" aria-label="Interactive map of Pacific Northwest auction houses"><div class="map-placeholder"><a href="auction-houses/#map-wrap">Open the full auction house directory</a></div></div>
<p class="notice" id="map-status" hidden></p>
<p class="map-legend"><span><span class="pin"></span>Street address</span><span><span class="pin pin-approx"></span>Approximate location</span><span><span class="pin pin-followed">★</span>Followed or saved</span></p>
</div>
<div class="home-results">
<h2 id="home-list-title">Auction houses across the Pacific Northwest</h2>
<p class="home-list-sub" id="home-list-sub">Enter a ZIP code or city to see the nearest houses first.</p>
<ul class="home-list" id="home-list">{"".join(item(h) for h in featured)}</ul>
<a class="home-all" id="home-all" href="auction-houses/">See all {len(H)} in the directory &rarr;</a>
</div>
</div>
</div></section>

<section class="home-alerts"><div class="wrap">
<p>Get alerts for the houses you follow: fee changes, new houses near you, weekly upcoming auctions. No change, no email.</p>
<a class="btn" id="home-alerts-cta" href="alerts/">Get alerts</a>
</div></section>

<section class="home-section"><div class="wrap">
<div class="home-calc">
<div><h2>Know your max bid before you bid</h2>
<p>Enter what you expect to sell an item for and the auction's fees. The free calculator works out the highest bid that still earns your target profit.</p></div>
<form class="home-calc-form" action="tools/auction-calculator/" method="get">
<div><label for="t-resale">Expected resale price ($)</label><input id="t-resale" name="resale" type="number" min="0" step="0.01" placeholder="100"></div>
<div><label for="t-bp">Buyer's premium (%)</label><input id="t-bp" name="bp" type="number" min="0" step="0.01" placeholder="15"></div>
<div><label for="t-tax">Sales tax (%)</label><input id="t-tax" name="tax" type="number" min="0" step="0.01" placeholder="10"></div>
<button class="btn" type="submit">Calculate my max bid</button>
</form>
</div>
</div></section>

<section class="home-section home-tight"><div class="wrap">
<article class="hub-card home-row-card"><div><h2><a href="tools/ebay-fee-calculator/">Free eBay Fee &amp; Profit Calculator</a></h2>
<p>Estimate eBay fees, net profit and ROI on a sale, including shipping.</p></div>
<a class="btn" href="tools/ebay-fee-calculator/">Open eBay fee calculator</a></article>
</div></section>

<section class="home-section home-tight"><div class="wrap">
<article class="hub-card home-product">
<a class="home-product-img" href="{ETSY}"><picture><source srcset="assets/reseller-auction-profit-system-v2.webp" type="image/webp"><img src="assets/reseller-auction-profit-system-v2.jpg" width="1000" height="800" loading="lazy" alt="All-in-One Reseller and Auction Profit System v2.0 spreadsheet dashboard"></picture></a>
<div><h2><a href="{ETSY}">All-in-One Reseller &amp; Auction Profit System v2.0</a></h2>
<p>Max-bid calculator, auction-day tracker, inventory &amp; sales log, platform fee presets and Schedule C tax summary in one spreadsheet for Excel and Google Sheets.</p>
<div class="price"><span class="now" data-sale>$14.99</span><span class="was" data-sale>$19.99</span><span class="tag" data-sale>25% off</span><span class="now" data-nosale hidden>$19.99</span></div>
<p class="small" data-sale>Launch sale price through Jan 16, 2027.</p>
<a class="btn" href="{ETSY}">View on Etsy</a></div>
</article>
</div></section>

<section class="home-section"><div class="wrap">
<h2 class="home-guides-title">Reseller guides</h2>
<div class="hub-grid home-guides">
<article class="hub-card"><h3><a href="glossary/">Auction &amp; Reselling Glossary</a></h3><p>Plain-English definitions of buyer's premium, reserve, lot and other auction terms.</p></article>
<article class="hub-card"><h3><a href="sales-tax-guide/">Sales Tax Guide</a></h3><p>Washington reseller permits and B&amp;O tax, Oregon's no-sales-tax rule, and Idaho seller's permits.</p></article>
<article class="hub-card"><h3><a href="shipping-guide/">Shipping &amp; Packing Guide</a></h3><p>USPS, UPS and FedEx basics, eBay labels, dimensional weight and packing supplies.</p></article>
<article class="hub-card"><h3><a href="pricing-research/">Pricing Research</a></h3><p>How to find comparable sold prices with free and paid pricing tools.</p></article>
</div>
</div></section>
<script type="application/json" id="map-data">{j(map_data)}</script>
<script type="application/json" id="home-data">{j({"houses":home_data,"assets":assets,"featured":[H.index(h) for h in featured]})}</script>'''

    js = '<script defer src="data/alerts-config.js"></script><script defer src="assets/follow.js"></script><script defer src="assets/home.js"></script>'
    page("index.html", title, desc, body,
         [webpage("", title, desc, "WebSite"), {"@context":"https://schema.org","@type":"Organization",**{k:v for k,v in ORG.items() if k!="@type"}}],
         hero=None, extra_js=js, extra_head=f"<style>\n{HOME_CSS}\n</style>")
    p = os.path.join(ROOT, "index.html")
    s = open(p).read()
    s = s.replace('''<p class="wrap" style="margin-top:14px"><span class="notice draft" style="display:block"><strong>Draft for review.</strong> Not published. Details were checked in Dec 2026 and can change; always confirm on the source site.</span></p>\n''', "", 1)
    style = f"<style>\n{HOME_CSS}\n</style>"
    s = s.replace(style, "", 1).replace("</head>", style + "\n</head>", 1)
    open(p, "w").write(s)

HOME_CSS = r"""
main.prose .home-hero{background:var(--navy);color:#fff;padding:28px 0 30px}
.home-intro h1{font-size:clamp(1.85rem,4vw,2.85rem);line-height:1.12;margin:0 0 12px;font-weight:800;max-width:980px}
.home-intro p{color:#d6e0f5;font-size:clamp(1rem,1.6vw,1.16rem);margin:0 0 20px;max-width:850px}
.home-search{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:end;background:#fff;border-radius:14px;padding:14px;color:var(--ink)}
.home-search label,.home-calc-form label{display:block;font-weight:700;font-size:.84rem;color:var(--navy);margin-bottom:4px}
.home-search input,.home-search select,.home-calc-form input{width:100%;min-height:46px;padding:9px 11px;border:1.5px solid #c9d2e3;border-radius:9px;font:inherit;font-size:16px;background:#fff;color:var(--ink)}
.hs-where{grid-column:1/-1}
.home-search .btn{border:0;min-height:46px;padding:9px 16px;max-width:none;cursor:pointer;font-family:inherit}
.home-search .near-me{background:#eef2f9;color:var(--navy);box-shadow:none;border:1.5px solid #c9d2e3}
.hs-radius{grid-column:1/-1}
.home-search button[type=submit]{grid-column:1}
main.prose .home-hero .home-msg{color:#fff;font-size:.9rem;margin:0;min-height:10px;padding:0}
main.prose .home-hero .home-msg:not(:empty){padding:8px 0 0}
.home-tool{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;margin-top:14px}
.home-map{margin:0;min-width:0}
#auction-map.map-placeholder{display:none}
.map-placeholder{height:100%;display:flex;align-items:center;justify-content:center;padding:20px;text-align:center;background:linear-gradient(135deg,#e6ebf2,#f5f7fb);color:var(--navy);font-weight:700}
.home-map #auction-map{height:360px}
.home-map .map-legend{color:#d6e0f5;font-size:.82rem;margin:10px 0 0}
.home-results{background:#fff;color:var(--ink);border-radius:14px;padding:16px;min-width:0}
.home-results h2{font-size:1.2rem;line-height:1.25;margin:0 0 4px;color:var(--navy)}
.home-results p{margin:0}
.home-list-sub{font-size:.86rem;color:var(--muted);margin-bottom:8px!important}
.home-list{list-style:none;padding:0;margin:0}
.prose .home-list li{max-width:none}
.home-house{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 0;border-bottom:1px solid #e4e9f2}
.home-house-body{min-width:0}
.home-house h3{font-size:.98rem;line-height:1.25;margin:0 0 3px;color:var(--navy)}
.home-house p{font-size:.83rem;line-height:1.4;color:var(--muted);margin-top:2px;overflow-wrap:anywhere}
.home-house p strong{color:var(--ink)}
.home-house .follow-btn,.home-house .follow-link{margin:0;flex:none}
.home-all{display:block;padding-top:14px;font-weight:700;text-align:center}
main.prose .home-alerts{background:#eef2f9;padding:14px 0;border-bottom:1px solid #d7dfec}
.home-alerts .wrap{display:flex;flex-direction:column;align-items:flex-start;gap:10px}
.home-alerts p{margin:0;font-weight:600;color:var(--navy)}
main.prose .home-section{padding:32px 0}
main.prose .home-tight{padding:0 0 22px}
.home-calc{background:var(--navy);color:#fff;border-radius:var(--r);padding:22px;display:grid;gap:16px}
.home-calc h2,.home-row-card h2,.home-product h2{margin:0 0 8px;font-size:1.4rem;line-height:1.2}
.home-calc h2{color:#fff}
.home-calc p{color:#d6e0f5;margin:0}
.home-calc-form{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:end}
.home-calc-form label{color:#fff}
.home-calc-form .btn{border:0;cursor:pointer;min-height:46px;grid-column:1/-1}
.home-row-card{flex-direction:column;align-items:flex-start;gap:4px}
.home-row-card h2 a,.home-product h2 a{color:var(--navy);text-decoration:none}
.home-product{display:grid;grid-template-columns:1fr;gap:18px}
.home-product-img img{width:100%;height:auto;display:block;border-radius:10px}
.home-guides-title{margin:0 0 16px;color:var(--navy)}
.home-guides{grid-template-columns:repeat(2,minmax(0,1fr))}
@media(min-width:1000px){.home-guides{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media(max-width:500px){.home-guides{grid-template-columns:1fr}}
.home-row-card>div{flex:1}
.home-product .btn{margin-top:0}
.home-intro h1,.home-calc h2,.home-row-card h2,.home-product h2,.prose .home-guides-title{margin-top:0}
.hub-grid .hub-card h3{margin-top:0}
.home-draft{margin-top:22px}
@media(max-width:600px){main.prose .home-hero{padding:22px 0}.home-search .btn,.home-alerts .btn{width:100%}.home-house .follow-btn,.home-house .follow-link{padding:5px 11px}}
@media(min-width:760px){
.home-search{grid-template-columns:minmax(0,2fr) 150px auto auto}
.hs-where,.hs-radius{grid-column:auto}
.home-search button[type=submit]{grid-column:auto}
.home-alerts .wrap{flex-direction:row;align-items:center;justify-content:space-between;gap:20px}
.home-alerts p{margin:0}
.home-calc{grid-template-columns:1fr 1.15fr;align-items:center;padding:30px}
.home-calc-form{grid-template-columns:repeat(3,1fr)}
.home-row-card{flex-direction:row;align-items:center;justify-content:space-between;gap:20px}
.home-row-card p{margin:0}
.home-row-card .btn{flex:none}
.home-product{grid-template-columns:320px 1fr;align-items:center}
main.prose .home-hero{padding:36px 0 38px}
}
@media(min-width:900px){
.home-tool{grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);align-items:stretch}
.home-map{display:flex;flex-direction:column}
.home-map #auction-map{flex:1;height:auto;min-height:620px}
}
"""
