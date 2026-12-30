#!/usr/bin/env python3
"""Builds the reselling.shippityshop.com draft pages. Local only."""
import json, html, os, re
ROOT = os.path.dirname(os.path.abspath(__file__))
BASE = "https://reselling.shippityshop.com"
ETSY = "https://shippityshopdigital.etsy.com/listing/4649054542/reseller-spreadsheet-auction-max-bid"
CALC = BASE + "/tools/auction-calculator/"
e = html.escape

NAV = [("auction-houses/", "Map & Directory"), ("alerts/", "Alerts"),
       ("tools/", "Tools"), ("guides/", "Guides")]
GUIDES = [("glossary/", "Glossary"), ("sales-tax-guide/", "Sales Tax Guide"), ("shipping-guide/", "Shipping Guide"), ("pricing-research/", "Pricing Research")]

CSS_EXTRA = """
header .nav{padding:14px 20px}
@media(max-width:600px){header .nav-links{width:100%;justify-content:flex-start;gap:4px 18px}header .nav-links a.link{display:inline-block;padding:6px 0;font-size:.92rem}}
.nav-links a.link.active{color:#fff;text-decoration:underline;text-underline-offset:6px}
.page-hero{padding:36px 0 40px}
.page-hero h1{font-size:clamp(1.8rem,4.4vw,2.8rem);line-height:1.15;margin:.2em 0 .35em;font-weight:800}
.page-hero p{font-size:clamp(1rem,2vw,1.18rem);color:#d6e0f5;max-width:760px;margin:0}
.crumbs{font-size:.88rem;color:#d6e0f5;margin:0 0 6px}
.crumbs a{color:#d6e0f5}
main.prose section{padding:36px 0}
.prose h2{margin-top:1.2em}
.prose h3{color:var(--navy2);margin:1.2em 0 .3em}
.prose p,.prose li{max-width:80ch}
.prose .wrap>p,.prose .wrap>ul,.prose .wrap>ol{font-size:1.02rem}
.notice{background:#fff8e1;border-left:5px solid #f0b429;padding:14px 18px;border-radius:8px;margin:18px 0}
.notice.draft{background:#fde4ea;border-left-color:var(--red)}
.callout{background:#fff;border-radius:var(--r);padding:20px 22px;box-shadow:0 1px 3px rgba(16,24,40,.08);border-top:4px solid var(--navy);margin:20px 0}
.sources{font-size:.92rem;color:var(--muted)}
.sources li{margin:.25em 0}
.filters{display:grid;gap:12px;grid-template-columns:2fr 1fr 1fr 1fr;background:#fff;padding:16px;border-radius:var(--r);box-shadow:0 1px 3px rgba(16,24,40,.08);margin:0 0 14px}
.filters label{display:block;font-weight:700;font-size:.85rem;color:var(--navy);margin-bottom:4px}
.filters input,.filters select{width:100%;padding:10px 12px;border:1px solid #c9d2e3;border-radius:8px;font:inherit;background:#fff}
.count{color:var(--muted);margin:0 0 10px}
.tablewrap{overflow-x:auto;background:#fff;border-radius:var(--r);box-shadow:0 1px 3px rgba(16,24,40,.08)}
table.dir{border-collapse:collapse;width:100%;font-size:.92rem;min-width:980px}
table.dir th{background:var(--navy);color:#fff;text-align:left;padding:10px;vertical-align:bottom;font-size:.85rem}
table.dir td{padding:10px;border-top:1px solid #e4e9f2;vertical-align:top}
table.dir tr.unverified td{background:#fff8e1}
table.dir td.name{font-weight:700;min-width:150px}
.badge{display:inline-block;font-size:.72rem;font-weight:700;padding:2px 8px;border-radius:999px;background:#fde4ea;color:#b0102f;margin-top:4px}
.badge.ok{background:var(--green-l);color:#1b5e20}
.small{font-size:.82rem;color:var(--muted)}
.cards{display:none}
.hub-grid{display:grid;gap:20px;grid-template-columns:repeat(auto-fill,minmax(280px,1fr))}
.hub-card{background:#fff;border-radius:var(--r);padding:22px;box-shadow:0 1px 3px rgba(16,24,40,.08),0 6px 18px rgba(16,24,40,.06);border-top:4px solid var(--green);display:flex;flex-direction:column}
.hub-card h3{margin:0 0 6px;font-size:1.15rem}
.hub-card h3 a{text-decoration:none}
.hub-card p{color:var(--muted);margin:0 0 12px;flex:1}
.glossary dt{font-weight:800;color:var(--navy);margin-top:18px;font-size:1.08rem}
.glossary dd{margin:4px 0 0;max-width:80ch}
.az{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0;padding:0;list-style:none}
.az a{display:inline-block;padding:4px 10px;border-radius:999px;background:#dfe6f3;text-decoration:none;font-weight:700;font-size:.9rem}
.tool-card .btn{align-self:flex-start;padding:10px 18px}
@media (max-width:800px){.filters{grid-template-columns:1fr 1fr}}
@media (max-width:600px){
 .nav-links{display:flex;flex-wrap:wrap;gap:6px 12px;justify-content:flex-end}
 .nav-links a.link{display:inline;font-size:.85rem}
 .nav{flex-wrap:wrap}
 .filters{grid-template-columns:1fr}
 .tablewrap{display:none}
 .cards{display:grid;gap:14px}
 .hcard{background:#fff;border-radius:var(--r);padding:16px;box-shadow:0 1px 3px rgba(16,24,40,.08)}
 .hcard.unverified{background:#fff8e1}
 .hcard h3{margin:0 0 4px;font-size:1.08rem;color:var(--navy)}
 .hcard dl{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;margin:8px 0;font-size:.92rem}
 .hcard dt{font-weight:700;color:var(--muted)}
 .hcard dd{margin:0}
}

.map-wrap{margin:18px 0 22px}
#auction-map{height:480px;width:100%;border-radius:var(--r);overflow:hidden;box-shadow:0 1px 3px rgba(16,24,40,.15);z-index:0;isolation:isolate;background:#e6ebf2}
.map-legend{display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;font-size:.86rem;color:var(--muted);margin:8px 0 0}
.pin-wrap{background:transparent;border:0}
.pin{display:block;width:24px;height:24px;margin:4px 0 0 1px;border-radius:50%;background:#002868;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45)}
.pin-approx{background:#d97706}
.map-legend .pin{display:inline-block;margin:0 4px;width:12px;height:12px}
.map-pop{font-size:.9rem;line-height:1.45}
.map-pop-links{display:flex;flex-direction:column;gap:3px;margin-top:8px;font-weight:600}
#auction-map img{max-width:none!important;display:inline}
@media(max-width:600px){#auction-map{height:360px}.leaflet-popup-content{width:210px!important}}

.alert-form{background:#fff;border-radius:var(--r);padding:22px;box-shadow:0 1px 3px rgba(16,24,40,.08);max-width:820px}
.alert-form fieldset{border:1px solid #dbe2ee;border-radius:10px;padding:14px 16px;margin:0 0 16px}
.alert-form legend{font-weight:800;color:var(--navy);padding:0 6px}
.alert-form label{display:block;font-weight:600;margin:8px 0 4px}
.alert-form input[type=email],.alert-form input[type=text],.alert-form select{width:100%;padding:10px 12px;border:1px solid #c9d2e3;border-radius:8px;font:inherit;background:#fff}
.alert-form .check{display:flex;gap:10px;align-items:flex-start;font-weight:500;margin:8px 0}
.alert-form .check input{margin-top:5px;flex:none;width:18px;height:18px}
.alert-form .two{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.alert-form select[multiple]{min-height:220px}
.alert-note{max-width:820px}
.alert-form .alert-type{margin:10px 0}
.alert-form .alert-desc{margin-left:28px;margin-top:-4px}
.alert-form .combine-note{margin-top:0;font-weight:600;color:var(--navy)}
.alert-form .freq-help{margin:10px 0 0;padding-left:20px;font-size:.92rem}
.alert-summary{background:#eef2f9;border:2px solid var(--navy);border-radius:12px;padding:16px 18px;margin:16px 0}
.alert-summary h2{font-size:1.2rem;margin:0 0 8px;color:var(--navy)}
.alert-summary p{margin:0 0 8px}
.alert-form .alert-warning{font-size:.92rem}
.follow-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.follow-btn,.follow-link{display:inline-flex;align-items:center;justify-content:center;gap:4px;margin-top:8px;min-height:36px;padding:5px 14px;border:1.5px solid var(--navy);border-radius:999px;background:#fff;color:var(--navy);font:inherit;font-size:.85rem;font-weight:700;text-decoration:none;cursor:pointer;white-space:nowrap}
.follow-btn:hover,.follow-link:hover{background:#eef2f9}
.follow-btn[aria-pressed="true"]{background:var(--navy);color:#fff}
.follow-btn:focus-visible,.follow-link:focus-visible,.selected-houses button:focus-visible,.follow-toast a:focus-visible,.follow-toast button:focus-visible{outline:3px solid #f0b429;outline-offset:2px}
.follow-btn[aria-disabled="true"]{opacity:.65;cursor:wait}
.follow-star{color:#b77900;margin-right:5px;font-size:1.05rem}
.follow-star[hidden],#follow-filter[hidden],#pending-follows[hidden],.follow-toast[hidden],.selected-houses[hidden]{display:none}
#dir tbody tr.is-followed>td:first-child{box-shadow:inset 4px 0 0 #d99b00}
#dir tbody tr.is-followed:not(.unverified) td{background:#fffbea}
#cards .hcard.is-followed{box-shadow:0 0 0 2px #d99b00}
.pin.pin-followed{background:#ffd34d;color:#002868;border:2px solid #002868;text-align:center;line-height:20px;font-size:16px;font-weight:800;box-sizing:border-box}
.map-legend .pin.pin-followed{width:18px;height:18px;line-height:14px;font-size:11px;vertical-align:middle}
.marker-cluster.cluster-followed>div{background:#ffd34d!important;color:#002868}
.marker-cluster.cluster-followed>div:after{content:"★";display:block;line-height:0;font-size:11px;margin-top:0}
.marker-cluster.cluster-followed{background:rgba(255,211,77,.55)!important}
.map-pop{display:block}
.follow-filter{display:flex;flex-wrap:wrap;align-items:center;gap:8px 18px;margin:0 0 10px;font-size:.94rem}
.follow-filter label{display:inline-flex;align-items:center;gap:8px;font-weight:600;color:var(--navy);cursor:pointer;min-height:36px}
.follow-filter input{width:18px;height:18px;accent-color:var(--navy)}
.follow-filter p{margin:0;color:var(--muted)}
.follow-toast{position:fixed;z-index:2000;left:50%;bottom:20px;transform:translateX(-50%);width:max-content;max-width:calc(100% - 24px);box-sizing:border-box;display:flex;align-items:center;gap:12px;background:var(--navy);color:#fff;padding:12px 14px 12px 18px;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.25);font-size:.95rem}
.follow-toast a{color:#fff;font-weight:700;text-decoration:underline;white-space:nowrap}
.follow-toast-close{border:0;background:transparent;color:#fff;font-size:1.35rem;line-height:1;cursor:pointer;padding:2px 6px}
.selected-houses{background:#fffbea;border:1.5px solid #e6c766;border-radius:10px;padding:14px 16px;margin:0 0 16px}
.selected-houses h2{font-size:1.05rem;margin:0 0 10px;color:var(--navy)}
.selected-houses ul{display:flex;flex-wrap:wrap;gap:8px;list-style:none;margin:0 0 8px;padding:0}
.selected-houses li{display:inline-flex;align-items:center;gap:6px;max-width:100%;background:#fff;border:1px solid var(--navy);color:var(--navy);border-radius:999px;padding:3px 4px 3px 12px;font-size:.9rem;font-weight:600;overflow-wrap:anywhere}
.selected-houses li:before{content:"★";color:#b77900}
.selected-houses button{flex:none;width:28px;height:28px;border-radius:50%;background:#eef2f9;color:var(--navy);padding:0;font-size:1.1rem!important;line-height:1}
@media(max-width:600px){.follow-btn,.follow-link{min-height:44px;padding:7px 18px}.follow-toast{bottom:12px}.follow-toast-msg{display:block}}
.alert-form .hint{font-size:.88rem;color:var(--muted);margin:4px 0 0}
.alert-form button{border:0;cursor:pointer;font:inherit}
.alert-form button:disabled{opacity:.6;cursor:not-allowed}
.privacy{background:#eef2f9;border-radius:10px;padding:14px 18px;margin:16px 0}
.privacy ul{margin:6px 0 0;padding-left:20px}
#alert-status{margin-top:12px}
@media(max-width:600px){.alert-form .two{grid-template-columns:1fr}.alert-form{padding:16px}}
/* Account menu, sign-in modal, cross-tab banner, and area sync prompt */
.nav-auth{display:inline-flex;align-items:center;position:relative;margin-left:6px}
.nav-auth-btn{background:rgba(255,255,255,.14);color:#fff;border:1px solid rgba(255,255,255,.35);border-radius:999px;padding:6px 14px;font:inherit;font-size:.88rem;font-weight:700;cursor:pointer;line-height:1.2;display:inline-flex;align-items:center;gap:6px}
.nav-auth-btn:hover{background:rgba(255,255,255,.24)}
.nav-auth-email{max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block;vertical-align:bottom}
.nav-account{position:relative}
.nav-menu{position:absolute;right:0;top:calc(100% + 6px);min-width:170px;background:#fff;border:1px solid #d7dfec;border-radius:10px;box-shadow:0 8px 24px rgba(16,24,40,.18);padding:6px;z-index:2500;display:flex;flex-direction:column;gap:2px}
.nav-menu[hidden]{display:none}
.nav-menu a,.nav-menu button{display:block;width:100%;text-align:left;padding:8px 12px;border-radius:6px;border:0;background:transparent;color:var(--navy);font:inherit;font-size:.92rem;font-weight:600;text-decoration:none;cursor:pointer;box-sizing:border-box}
.nav-menu a:hover,.nav-menu button:hover{background:#eef2f9}
.ss-modal-backdrop{position:fixed;inset:0;background:rgba(16,24,40,.58);z-index:3000;display:flex;align-items:center;justify-content:center;padding:16px}
.ss-modal-backdrop[hidden]{display:none}
.ss-modal{position:relative;width:100%;max-width:440px;background:#fff;border-radius:14px;padding:24px 24px 22px;box-shadow:0 16px 48px rgba(16,24,40,.28);color:#101828}
.ss-modal h2{margin:0 28px 8px 0;font-size:1.25rem;color:var(--navy);line-height:1.25}
.ss-modal-sub{margin:0 0 16px;color:var(--muted);font-size:.95rem;line-height:1.45}
.ss-modal label{display:block;font-weight:700;font-size:.9rem;color:var(--navy);margin:0 0 6px}
.ss-modal input[type=email],.ss-modal input[type=text]{width:100%;padding:11px 12px;border:1px solid #c9d2e3;border-radius:8px;font:inherit;font-size:1rem;box-sizing:border-box;margin-bottom:12px}
.ss-modal #ss-code-input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:1.4rem;letter-spacing:3px;text-align:center;min-width:0}@media(max-width:600px){.ss-modal #ss-code-input{font-size:1.2rem;letter-spacing:1px;padding-left:6px;padding-right:6px}}
.ss-modal-btn{width:100%;padding:12px 16px;font-size:1rem}
.ss-modal-close{position:absolute;top:12px;right:12px;width:34px;height:34px;border:0;border-radius:50%;background:#eef2f9;color:var(--navy);font-size:1.4rem;line-height:1;cursor:pointer}
.ss-modal-consent{font-size:.82rem;color:var(--muted);margin:10px 0 6px;line-height:1.4}
.ss-modal-alt{margin:10px 0 0;text-align:center}
.ss-link-btn{background:none;border:0;padding:4px;color:var(--navy);font:inherit;font-size:.9rem;font-weight:600;text-decoration:underline;cursor:pointer}
.ss-modal-msg{margin:12px 0 0;padding:10px 12px;border-radius:8px;background:#eef2f9;color:var(--navy);font-size:.9rem}
.ss-modal-msg.is-error{background:#fde4ea;color:#b0102f}
.ss-tab-banner{background:#e8f5e9;border-bottom:1px solid #a5d6a7;color:#1b5e20;padding:10px 0;font-size:.94rem}
.ss-tab-banner-inner{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.ss-tab-banner-actions{display:flex;gap:8px;align-items:center}
.ss-area-prompt{position:fixed;z-index:2100;left:50%;bottom:74px;transform:translateX(-50%);width:max-content;max-width:calc(100% - 24px);box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;background:#fff;color:#101828;border:2px solid var(--navy);padding:10px 14px;border-radius:12px;box-shadow:0 8px 28px rgba(16,24,40,.22);font-size:.92rem}
.ss-area-prompt-actions{display:flex;gap:8px;align-items:center}
.ss-area-btn{display:inline-block;padding:6px 12px;border-radius:8px;border:1px solid #c9d2e3;background:#fff;color:var(--navy);font:inherit;font-size:.86rem;font-weight:700;cursor:pointer;text-decoration:none}
.ss-area-btn-primary{background:var(--navy);color:#fff;border-color:var(--navy)}
.account-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;background:#eef2f9;padding:12px 16px;border-radius:10px;margin:0 0 18px}
.add-house-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.add-house-row select{flex:1;min-width:220px}
"""

def base_css():
    source = "/workspace/money-maker/deploy/tools-site/index.html"
    if os.path.exists(source):
        s = open(source).read()
        m = re.search(r"<style>(.*?)</style>", s, re.S)
        if m:
            return m.group(1)
    # The old tools site now redirects; reuse the hub's existing stylesheet.
    s = open(os.path.join(ROOT, "glossary", "index.html")).read()
    css = re.search(r"<style>\n(.*?)\n</style>", s, re.S).group(1)
    marker = "\nheader .nav{padding:14px 20px}"
    idx = css.find(marker)
    return css[:idx].rstrip() if idx != -1 else css
def page(path, title, desc, body, ld=None, hero=None, extra_js="", extra_head=""):
    depth = path.count("/")
    rel = "../" * depth
    canon = BASE + "/" + path
    cur = path.replace("index.html","")
    def _active(h):
        if h == "guides/": return cur in [g for g,_ in GUIDES] or cur == "guides/"
        if h == "alerts/": return cur.startswith("alerts/")
        return h == cur and h != "auction-houses/#map-wrap"
    nav = "".join(f'<a class="link{" active" if _active(h) else ""}" href="{rel}{h}"{" aria-current=\"page\"" if _active(h) else ""}>{e(t)}</a>' for h, t in NAV)
    lds = "\n".join(f'<script type="application/ld+json">\n{json.dumps(x, ensure_ascii=False)}\n</script>' for x in (ld or []))
    crumb = ""
    if path != "index.html":
        label = dict(NAV + GUIDES + [("alerts/manage/", "Manage alerts"), ("tools/more/", "More free tools"), ("", "Home")]).get(path.replace("index.html",""), "")
        if path.startswith("alerts/manage"): label = "Manage alerts"
        if path.replace("index.html","") in [g for g,_ in GUIDES]:
            crumb = f'<p class="crumbs"><a href="{rel}">Home</a> &rsaquo; <a href="{rel}guides/">Guides</a> &rsaquo; {e(label)}</p>'
        elif path.startswith("tools/more/"):
            label = {"tools/more/": "More free tools", "tools/more/debt-payoff-calculator/": "Debt Payoff Calculator", "tools/more/pto-calculator/": "PTO Calculator"}.get(cur, "")
            crumb = f'<p class="crumbs"><a href="{rel}">Home</a> &rsaquo; <a href="{rel}tools/">Tools</a> &rsaquo; ' + (f'<a href="{rel}tools/more/">More free tools</a> &rsaquo; {e(label)}' if cur != "tools/more/" else "More free tools") + '</p>'
        elif path.startswith("tools/") and cur != "tools/":
            label = {"tools/auction-calculator/": "Auction Max-Bid Calculator", "tools/ebay-fee-calculator/": "eBay Fee Calculator"}.get(cur, "")
            crumb = f'<p class="crumbs"><a href="{rel}">Home</a> &rsaquo; <a href="{rel}tools/">Tools</a> &rsaquo; {e(label)}</p>'
        elif path.startswith("alerts/manage"):
            crumb = f'<p class="crumbs"><a href="{rel}">Home</a> &rsaquo; <a href="{rel}alerts/">Alerts</a> &rsaquo; Manage alerts</p>'
        else:
            crumb = f'<p class="crumbs"><a href="{rel}">Home</a> &rsaquo; {e(label)}</p>'
    hero_html = f'<div class="wrap page-hero">{crumb}<h1>{hero[0]}</h1><p>{hero[1]}</p></div>' if hero else ""
    out = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{canon}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="ShippityShop Reselling Hub">
<meta property="og:locale" content="en_US">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{canon}">
<meta property="og:image" content="{BASE}/assets/og-image.jpg">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#002868">
<link rel="icon" href="{rel}favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="{rel}favicon-32.png">
<link rel="apple-touch-icon" href="{rel}apple-touch-icon.png">
{lds}
{extra_head}
<style>
{base_css()}
{CSS_EXTRA}
</style>
</head>
<body>
<div class="sale" data-sale>Launch sale: <strong>25% off the Reseller &amp; Auction Profit System v2.0</strong> on Etsy through Jan 16, 2027. <a href="{ETSY}">Get it for $14.99 &rarr;</a></div>
<header>
  <div class="wrap nav">
    <a class="brand" href="{rel}" aria-label="ShippityShop Reselling Hub home">
      <img src="{rel}assets/logo-mark-128.png" width="46" height="46" alt="ShippityShop winged box logo">
      <span>Shippity<b>Shop</b></span>
    </a>
    <nav class="nav-links" aria-label="Main">{nav}</nav>
  </div>
  {hero_html}
</header>
<main class="prose">
{body}
</main>
<footer>
  <div class="wrap">
    <p><a href="{rel}">Home</a> &middot; {' &middot; '.join(f'<a href="{rel}{h}">{e(t)}</a>' for h,t in NAV)} &middot; <a href="{rel}alerts/">My alerts</a></p>
    <p>Guides: {' &middot; '.join(f'<a href="{rel}{h}">{e(t)}</a>' for h,t in GUIDES)}</p>
    <p><a href="{rel}tools/more/">More free tools</a> &middot; <a href="https://shippityshopdigital.etsy.com">Etsy Shop</a></p>
    <p>Information on this site is for general guidance only and is not tax, legal or financial advice. Auction houses and platforms named here are not affiliated with Shippity Shop LLC.</p>
    <p>&copy; 2026 Shippity Shop LLC. Etsy is a trademark of Etsy, Inc.</p>
  </div>
</footer>
<script>
(function(){{ if (Date.now() > Date.parse('2027-01-17T08:00:00Z')) {{
  document.querySelectorAll('[data-sale]').forEach(function(e){{e.hidden=true;}});
  document.querySelectorAll('[data-nosale]').forEach(function(e){{e.hidden=false;}}); }} }})();
</script>
<script defer src="{rel}data/alerts-config.js"></script>
<script defer src="{rel}assets/account.js?v=20261230-6"></script>
{extra_js}
</body>
</html>
"""
    full = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    open(full, "w").write(out)

ORG = {"@type": "Organization", "name": "Shippity Shop LLC", "alternateName": "ShippityShop", "url": BASE + "/", "logo": BASE + "/apple-touch-icon.png"}
def crumbs(path, label):
    items = [{"@type": "ListItem", "position": 1, "name": "Home", "item": BASE + "/"}]
    if path:
        items.append({"@type": "ListItem", "position": 2, "name": label, "item": BASE + "/" + path})
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": items}
def webpage(path, title, desc, typ="WebPage"):
    return {"@context": "https://schema.org", "@type": typ, "name": title, "description": desc, "url": BASE + "/" + path, "inLanguage": "en-US", "publisher": ORG, "dateModified": "2026-12-29"}
