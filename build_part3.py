#!/usr/bin/env python3
import os
from build_common import *
e = html.escape
DISCLAIM = '<div class="notice"><strong>Not tax or legal advice.</strong> This guide summarizes public information from official sources for general education. Rules change and your situation may differ. Check the linked agency pages or talk to a tax professional or the agency before acting.</div>'

# ---------------- SALES TAX ----------------
title = "WA Reseller Permit Guide, Oregon & Idaho Sales Tax for Resellers"
desc = "WA reseller permit guide for online resellers, plus B&O tax and marketplace facilitator rules for eBay and Etsy, Oregon no-sales-tax rules, and Idaho seller's permits. Official sources linked."
body = f'''<section><div class="wrap">
<p class="small">Last reviewed: December 29, 2026.</p>
{DISCLAIM}
<p>If you buy at auctions and resell online, the rules depend on where your business is and where your buyers are. Here's a plain overview for Washington, Oregon and Idaho, with links to the official pages.</p>

<h2 id="wa">Washington: reseller permit, B&amp;O tax and marketplaces</h2>
<h3>Reseller permit</h3>
<ul>
<li>Washington reseller permits let retailers and wholesalers buy items for resale without paying sales tax. You need the appropriate Washington business license and endorsements to get one.</li>
<li>Permits are generally valid for four years, but only two years in some cases, including businesses open less than 12 months.</li>
<li>Use the permit only for items you resell in the regular course of business. You may not use it for personal items, giveaways, or supplies and equipment used in the business.</li>
<li>Misuse can mean owing the tax plus a 50% penalty. If you buy for resale without a valid permit, you can pay sales tax and later take a "Taxable Amount for Tax Paid at Source" deduction, or request a refund from the Department of Revenue.</li>
</ul>
<h3>B&amp;O tax</h3>
<p>Washington has no personal income tax, but businesses pay business and occupation (B&amp;O) tax on gross receipts. The Department of Revenue lists the retailing B&amp;O rate as 0.471% and wholesaling as 0.484%. A November 2026 special notice says that starting January 1, 2027, the rate for several classifications, including retailing and wholesaling, increases to 0.5%.</p>
<h3>Marketplace facilitators (eBay, Etsy)</h3>
<ul>
<li>A marketplace seller is anyone selling through a marketplace run by a marketplace facilitator. Large platforms such as eBay and Etsy act as marketplace facilitators in states that require it; confirm on your seller account.</li>
<li>A marketplace seller does not have to collect Washington sales tax on sales made through a marketplace facilitator if it has documentation showing the facilitator collects and reports that tax.</li>
<li>Marketplace sellers with Washington nexus still must register and report B&amp;O tax, even if they sell only through facilitators. Sales through facilitators are reported, with a deduction for retail sales tax collected by the facilitator.</li>
<li>Gross income includes shipping charges, and you may not deduct marketplace commissions or fees.</li>
<li>If you also sell directly (for example, at a local sale or your own website), you generally collect and report sales tax on those sales yourself.</li>
</ul>

<h2 id="or">Oregon: no general sales tax</h2>
<ul>
<li>The Oregon Department of Revenue says Oregon doesn't have a general sales or use tax. It does have a vehicle use tax on new vehicles bought outside the state.</li>
<li>Oregon offers an Oregon Business Registry Resale Certificate for Oregon buyers who purchase goods outside the state to resell in Oregon. You give it to the out-of-state seller, who may accept it but isn't required to. Some states, including Washington, may require their own form.</li>
<li>Oregon online sellers with buyers in states that have sales tax may need to collect and pay tax to those states if they meet that state's requirements.</li>
</ul>

<h2 id="id">Idaho: seller's permit and resale certificate</h2>
<ul>
<li>The Idaho State Tax Commission says almost every seller in Idaho needs a seller's permit, for example anyone making more than two sales in 12 months unless they qualify as a small seller.</li>
<li>You don't need an Idaho seller's permit if you sell only on third-party websites or social media sites registered with the Tax Commission as marketplace facilitators, which collect and send in Idaho sales tax for you.</li>
<li>To buy goods for resale from Idaho sellers without paying sales tax, give the seller a completed Form ST-101, Sales Tax Resale or Exemption Certificate. Out-of-state businesses can use the Uniform Sales and Use Tax Certificate (Multijurisdiction) instead.</li>
<li>Pay tax on items you won't resell, such as shelving, supplies and equipment, and on resale inventory you use yourself or give away.</li>
</ul>

<h2>Buying at auction with a resale document</h2>
<p>Auction houses set their own rules for accepting resale documents, and some require them before the sale. Ask the auction house ahead of time and bring your permit or certificate. Remember that a reseller permit covers items for resale only.</p>

<h2>Official sources</h2>
<ul class="sources">
<li><a href="https://dor.wa.gov/taxes-rates/retail-sales-tax/reseller-permits">Washington DOR: Reseller permits</a></li>
<li><a href="https://dor.wa.gov/taxes-rates/retail-sales-tax/marketplace-fairness-leveling-playing-field/marketplace-sellers">Washington DOR: Marketplace sellers</a></li>
<li><a href="https://dor.wa.gov/taxes-rates/business-occupation-tax/business-occupation-tax-classifications">Washington DOR: B&amp;O tax classifications and rates</a></li>
<li><a href="https://dor.wa.gov/forms-publications/publications-subject/special-notices/bo-tax-rate-increases-05-certain-activities-and-new-line-codes">Washington DOR: B&amp;O rate increases to 0.5% (effective Jan 1, 2027)</a></li>
<li><a href="https://www.oregon.gov/dor/programs/businesses/pages/sales-tax.aspx">Oregon DOR: Sales tax in Oregon</a></li>
<li><a href="https://tax.idaho.gov/taxes/sales-use/permits/who-needs-a-sellers-permit/">Idaho State Tax Commission: Who needs a seller's permit?</a></li>
<li><a href="https://tax.idaho.gov/taxes/sales-use/permits/permits/">Idaho State Tax Commission: Regular seller's permit</a></li>
<li><a href="https://tax.idaho.gov/taxes/sales-use/guides-for-certain-groups/wholesalers/buying-goods/">Idaho State Tax Commission: Buying goods for resale (Form ST-101)</a></li>
</ul>
<p>Related: <a href="../glossary/">glossary</a> &middot; <a href="../tools/">reseller tools</a> &middot; <a href="../shipping-guide/">shipping guide</a></p>
{DISCLAIM}
</div></section>'''
page("sales-tax-guide/index.html", title, desc, body, [webpage("sales-tax-guide/", title, desc), crumbs("sales-tax-guide/","Sales Tax Guide")],
     hero=("Reseller permit &amp; sales tax guide: WA, OR &amp; ID", "Washington reseller permits and B&amp;O tax, Oregon's no-sales-tax rules, and Idaho seller's permits, with official sources."))

# ---------------- SHIPPING ----------------
title = "Reseller Shipping Guide: USPS Ground Advantage, eBay Labels & Pirate Ship"
desc = "Shipping and packing guide for resellers: USPS Ground Advantage, UPS and FedEx basics, eBay shipping labels, Pirate Ship, dimensional weight and packing supplies."
body = f'''<section><div class="wrap">
<p class="small">Last reviewed: December 29, 2026. Carrier rules and rates change often, so check the carrier before you ship. No prices are listed here because rates depend on weight, size, distance and account.</p>

<h2>USPS Ground Advantage</h2>
<ul>
<li>USPS describes Ground Advantage as delivery in 2–5 days for mailable items up to 70 lb, with USPS Tracking, up to $100 of included insurance on qualifying shipments, and free Package Pickup where available.</li>
<li>USPS says Click-N-Ship gives lower Commercial Rates, and businesses can opt in to the Business Rate Card for more savings.</li>
<li>For commercial Ground Advantage, USPS applies dimensional weight when a parcel going to zones 1–9 is larger than 1 cubic foot (1,728 cubic inches). Nonstandard fees apply to long or bulky pieces.</li>
</ul>

<h2>UPS and FedEx basics</h2>
<ul>
<li>UPS and FedEx both offer ground and faster services, and both can be good options for heavier or larger items. Compare quotes for your exact package.</li>
<li>Both use dimensional weight pricing: you pay on the dimensional weight or the actual weight, whichever is greater.</li>
<li>Watch for surcharges on large, long or residential deliveries, and check each carrier's size and weight limits.</li>
</ul>

<h2>eBay shipping labels</h2>
<ul>
<li>eBay says its negotiated label rates can save money compared with post office or carrier retail prices for most services.</li>
<li>You can print USPS, FedEx or UPS labels from Orders in My eBay or Seller Hub. Tracking is uploaded to the order automatically, and you can print at home or, where available, use a QR code at a drop-off location.</li>
<li>Enter accurate weight and dimensions, rounded up to the nearest whole number, to avoid carrier adjustments.</li>
</ul>

<h2>Pirate Ship</h2>
<ul>
<li>Pirate Ship is free shipping software for USPS and UPS labels. It says it gives USPS Commercial Pricing to shippers of all sizes and discounted UPS rates, with no monthly fees or markup.</li>
<li>It's useful for sales outside eBay, such as Etsy, Facebook Marketplace or your own site.</li>
</ul>

<h2>Dimensional weight</h2>
<p>Dimensional weight = length × width × height (in inches), divided by a divisor. USPS uses 139 for parcels over 1 cubic foot, and FedEx lists 139 for U.S. shipments. Round measurements as each carrier instructs. A big, light box can cost more than its scale weight suggests, so use the smallest sturdy box or a mailer that fits.</p>

<h2>Packing supplies</h2>
<ul>
<li>Boxes in several sizes, poly mailers and padded mailers.</li>
<li>Bubble wrap, packing paper, and tape strong enough for the box weight.</li>
<li>A postal scale and a tape measure.</li>
<li>Labels or a printer, plus scissors and a marker.</li>
</ul>
<p>Free boxes and mailers are sometimes available from carriers; check current availability. Buying used boxes can save money, but avoid damaged or heavily labeled ones.</p>

<h2>Sources</h2>
<ul class="sources">
<li><a href="https://www.usps.com/business/ground-advantage.htm">USPS: Ground Advantage for Business</a></li>
<li><a href="https://pe.usps.com/text/qsg300/q280.htm">USPS Postal Explorer: QSG 280, Ground Advantage Commercial</a></li>
<li><a href="https://pe.usps.com/text/qsg300/q201e.htm">USPS Postal Explorer: dimensional weight examples (divisor 139)</a></li>
<li><a href="https://www.fedex.com/en-us/shipping/packaging/what-is-dimensional-weight.html">FedEx: What is dimensional weight?</a></li>
<li><a href="https://www.ups.com/us/en/support/shipping-support/shipping-dimensions-weight">UPS: Shipping package dimensions and weight limits</a></li>
<li><a href="https://www.ebay.com/help/selling/shipping-items/buying-printing-shipping-labels?id=4157">eBay: Printing and canceling shipping labels</a></li>
<li><a href="https://www.pirateship.com/">Pirate Ship</a> and <a href="https://support.pirateship.com/en/articles/1068006-i-ship-lots-of-packages-can-i-get-better-rates">Pirate Ship Support: discounts</a></li>
</ul>
<p>Related: <a href="../pricing-research/">pricing research</a> &middot; <a href="../tools/ebay-fee-calculator/">eBay fee calculator</a> &middot; <a href="../glossary/#dimensional-weight">dimensional weight definition</a></p>
</div></section>'''
page("shipping-guide/index.html", title, desc, body, [webpage("shipping-guide/", title, desc), crumbs("shipping-guide/","Shipping Guide")],
     hero=("Shipping &amp; packing guide for resellers", "USPS Ground Advantage, UPS, FedEx, eBay labels, Pirate Ship, dimensional weight and supplies."))

# ---------------- PRICING ----------------
title = "How to Price Items to Resell: Free Comp Tools & Sold Listings"
desc = "Pricing research for resellers: check eBay sold listings, use Product Research (formerly Terapeak) in Seller Hub, WorthPoint, Google Lens and Facebook Marketplace to find comps."
body = f'''<section><div class="wrap">
<p class="small">Last reviewed: December 29, 2026.</p>
<p>Before you bid or list, check what similar items actually sold for. Asking prices can be much higher than sold prices, so focus on completed sales.</p>

<h2>1. eBay sold listings (free)</h2>
<ol>
<li>Search eBay for the item, using the brand, model and key details.</li>
<li>In the filters, choose <strong>Sold items</strong> (or "Sold listings").</li>
<li>Look at several recent sales in the same condition, and note whether shipping was included.</li>
<li>Ignore outliers, such as lots, parts-only items or unusual bundles.</li>
</ol>

<h2>2. eBay Product Research, formerly Terapeak (free)</h2>
<p>eBay says Product Research (previously Terapeak Product Research) lets sellers research up to three years of eBay sales and pricing data, and is available at no cost in the eBay app and on desktop through Seller Hub, where it's the first option under the Research tab. You can search by keywords or product IDs and filter results. It shows average sold prices, sell-through and trends over a longer period than the regular sold filter.</p>

<h2>3. WorthPoint (paid)</h2>
<p>WorthPoint is a price guide for antiques, art and collectibles. Its site lists an All Access plan at $29.99 a month, which includes the Price Guide, Marks and Library, and says some tools, like the Dictionary, are free. It can help with older or rare items that rarely appear in recent eBay sales. Check current pricing before subscribing.</p>

<h2>4. Google Lens (free)</h2>
<p>If you don't know what an item is, take a photo with Google Lens or upload one to Google Images. Use the results to find the brand, model or pattern, then search that name in sold listings. Treat any price shown in image results as a lead, not a comp.</p>

<h2>5. Facebook Marketplace (free)</h2>
<p>Search Marketplace for the item and check local asking prices, especially for furniture and bulky items that sell locally. Asking prices aren't sold prices, so compare them with eBay sold data.</p>

<h2>Turn comps into a max bid</h2>
<p>Once you have a realistic resale price, subtract selling fees and shipping, then account for the buyer's premium and sales tax with the <a href="{CALC}">free auction max-bid calculator</a>. Local premiums are listed in the <a href="../auction-houses/">auction house directory</a>.</p>

<h2>Sources</h2>
<ul class="sources">
<li><a href="https://export.ebay.com/en/resources/seller-news/releases-archive/2024-july-seller-update/tools-you-can-trust/">eBay: Product Research (formerly Terapeak)</a></li>
<li><a href="https://www.worthpoint.com/page/about">WorthPoint: What is WorthPoint?</a></li>
<li><a href="https://www.ebay.com/">eBay</a> &middot; <a href="https://lens.google/">Google Lens</a> &middot; <a href="https://www.facebook.com/marketplace/">Facebook Marketplace</a></li>
</ul>
</div></section>'''
page("pricing-research/index.html", title, desc, body, [webpage("pricing-research/", title, desc), crumbs("pricing-research/","Pricing Research")],
     hero=("Pricing research: how to find comps", "Free and paid tools to check what items really sell for before you bid or list."))

# sitemap + robots
pages = ["", "auction-houses/", "tools/", "glossary/", "sales-tax-guide/", "shipping-guide/", "pricing-research/", "alerts/", "guides/", "tools/auction-calculator/index.html", "tools/ebay-fee-calculator/index.html", "tools/more/index.html", "tools/more/debt-payoff-calculator/index.html", "tools/more/pto-calculator/index.html"]
sm = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(f"  <url><loc>{BASE}/{p}</loc><lastmod>2026-12-29</lastmod></url>\n" for p in pages) + "</urlset>\n"
open(os.path.join(ROOT,"sitemap.xml"),"w").write(sm)
open(os.path.join(ROOT,"robots.txt"),"w").write(f"User-agent: *\nAllow: /\n\nSitemap: {BASE}/sitemap.xml\n")
print("guides done")
