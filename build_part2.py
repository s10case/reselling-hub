#!/usr/bin/env python3
import json, os
from build_common import *
e = html.escape

# ---------------- TOOLS ----------------
title = "Free Reseller Tools: Auction Max-Bid & eBay Fee Calculators"
desc = "Free reseller calculators for Pacific Northwest flippers: auction max-bid calculator for HiBid, Proxibid and GovDeals, eBay fee calculator, debt payoff and PTO tools."
tools = [
 ("auction-calculator/", "Free Auction Max-Bid Calculator", "Find the highest hammer bid that still hits your profit goal after buyer's premium, sales tax, selling fees and shipping."),
 ("ebay-fee-calculator/", "Free eBay Fee &amp; Profit Calculator", "Estimate eBay fees, net profit and ROI on a sale, including shipping."),
]
body = '<section><div class="wrap"><h2>Free calculators</h2><p class="sub">Free, no signup.</p><div class="hub-grid">' + "".join(
 f'<article class="hub-card tool-card"><h3><a href="{u}">{t}</a></h3><p>{d}</p><a class="btn" href="{u}">Open calculator</a></article>' for u,t,d in tools) + '</div></div></section>'
body += f'''<section id="products" style="padding-top:0"><div class="wrap"><h2>All-in-one reseller spreadsheet</h2>
<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(280px,1fr))">
<article class="card">
<a class="img rel" href="{ETSY}"><picture><source srcset="../assets/reseller-auction-profit-system-v2.webp" type="image/webp"><img src="../assets/reseller-auction-profit-system-v2.jpg" width="1000" height="800" alt="All-in-One Reseller and Auction Profit System v2.0 spreadsheet dashboard" loading="lazy"></picture></a>
<div class="body"><span class="label best">v2.0</span>
<h3><a href="{ETSY}">All-in-One Reseller &amp; Auction Profit System v2.0</a></h3>
<p>Max-bid calculator, auction-day tracker, inventory &amp; sales log, platform fee presets and Schedule C tax summary in one spreadsheet for Excel and Google Sheets.</p>
<div class="price"><span class="now" data-sale>$14.99</span><span class="was" data-sale>$19.99</span><span class="tag" data-sale>25% off</span><span class="now" data-nosale hidden>$19.99</span></div>
<p class="small" data-sale>Launch sale price through Jan 16, 2027.</p>
<a class="btn" href="{ETSY}">View on Etsy</a></div></article></div></div></section>
<section style="padding-top:0"><div class="wrap"><h2>Pair the tools with the guides</h2><ul>
<li>Look up a local buyer's premium in the <a href="../auction-houses/">PNW auction house directory</a>.</li>
<li>Check what an item sells for with the <a href="../pricing-research/">pricing research guide</a>.</li>
<li>Learn the terms in the <a href="../glossary/">auction glossary</a>.</li></ul></div></section>'''
page("tools/index.html", title, desc, body, [webpage("tools/", title, desc, "CollectionPage"), crumbs("tools/","Tools")],
     hero=("Free reseller tools", "Calculators for bidding, fees and profit, plus the all-in-one reseller spreadsheet."))

# ---------------- GLOSSARY ----------------
G = [
("Absolute auction","An auction where the item sells to the highest bidder regardless of price, with no reserve."),
("Absentee bid","A maximum bid left before a live auction. The auctioneer bids on your behalf up to that amount."),
("As-is, where-is","The item is sold in its current condition and location, with no warranty. Inspection before bidding matters."),
("Auction house","The business that runs an auction, lists the lots and collects payment."),
("Bid increment","The minimum amount by which a new bid must beat the current bid."),
("Bid retraction","Withdrawing a bid. Many online platforms limit or forbid this, so bid carefully."),
("BOLOs","Short for \"be on the lookout\": items a reseller watches for because they tend to sell well."),
("Buyer's premium","A percentage fee added to the winning bid (hammer price) and paid by the buyer. It varies by auction house and sometimes by payment method."),
("Cash discount","A lower buyer's premium or price offered when the buyer pays with cash or check instead of a card."),
("COGS","Cost of goods sold: what you paid for an item, including buyer's premium, inbound shipping and other costs to acquire it."),
("Comps","Comparable sales: recent sold prices of the same or very similar items, used to estimate resale value."),
("Consignment","When an owner gives items to an auction house or shop to sell on their behalf for a commission."),
("Cross-listing","Listing the same item on more than one marketplace, such as eBay, Etsy and Facebook Marketplace."),
("Dimensional weight","A billing weight based on package size. Carriers charge the greater of actual weight or dimensional weight."),
("Estate sale","A sale of the contents of a home, often after a move or death, held in person or online."),
("Extended bidding","See soft close."),
("Flipping","Buying an item at a low price and reselling it for a profit."),
("Hammer price","The winning bid amount before buyer's premium, taxes and fees are added."),
("Handling fee","A flat or per-lot fee some auction houses charge for packing or processing, separate from the buyer's premium."),
("HiBid","An online auction platform used by many local auction houses for timed and live webcast auctions."),
("Internet premium","The buyer's premium charged to online bidders, as shown on Proxibid listings. It can differ from the in-person rate."),
("Liquidation","Selling off inventory, returns or assets, often in bulk lots."),
("Listing fee","A fee a marketplace charges to create a listing. Many platforms include a number of free listings."),
("Lot","A single item or group of items sold as one unit in an auction."),
("Manifest","A list of the contents of a liquidation lot or pallet. Manifests are not always accurate."),
("Marketplace facilitator","A platform, such as eBay or Etsy, that collects and pays sales tax on behalf of its sellers in states that require it."),
("Max bid","The highest amount you are willing to pay. On proxy-bidding sites you enter your max and the site bids up only as needed."),
("No reserve","See absolute auction."),
("Opening bid","The starting bid for a lot."),
("Pallet","A bulk lot of goods sold together, often store returns or overstock."),
("Pickup window","The dates and hours when winning bidders can collect items. Missing it can lead to late or storage fees."),
("Preview","A time before the auction when bidders can inspect items in person."),
("Proxibid","An online auction platform often used for equipment, estate and consignment auctions."),
("Proxy bidding","Automatic bidding where the platform raises your bid only as much as needed, up to your maximum."),
("Relisting","Listing an unsold item again, sometimes at a lower starting price."),
("Reserve","A hidden minimum price the seller will accept. If bidding doesn't reach it, the item may not sell."),
("Reseller permit","A Washington document that lets a business buy items for resale without paying sales tax. Other states use seller's permits or resale certificates."),
("ROI","Return on investment: profit divided by total cost, shown as a percentage."),
("Sell-through rate","The share of listed items that actually sold over a period, often measured from sold versus unsold listings."),
("Seller's permit","A state permit allowing a business to make taxable retail sales and collect sales tax, used in Idaho."),
("Soft close","A rule that extends a lot's closing time when a bid arrives near the end, to prevent last-second sniping."),
("Sniping","Placing a bid in the final seconds of an auction."),
("Staggered close","Lots closing one after another, seconds apart, instead of all at once."),
("Storage fee","A charge for items not picked up within the pickup window."),
("Surplus auction","A sale of used equipment, vehicles and goods from government agencies, schools or businesses."),
("Timed auction","An online auction where each lot closes at a set time without a live auctioneer."),
("Unclaimed property","In auctions, items such as storage-unit or lost-and-found contents sold when owners can't be found. (It also refers to forgotten money held by states.)"),
("Winning bid","The highest bid when a lot closes. Your total cost also includes buyer's premium and any taxes or fees."),
]
G.sort(key=lambda x: x[0].lower())
letters = sorted(set(g[0][0].upper() for g in G))
az = '<ul class="az">' + "".join(f'<li><a href="#letter-{l}">{l}</a></li>' for l in letters) + "</ul>"
dl = []
seen=set()
for t,d in G:
    L=t[0].upper(); anchor=""
    if L not in seen:
        seen.add(L); anchor=f' id="letter-{L}"'
    slug = "".join(c if c.isalnum() else "-" for c in t.lower()).strip("-")
    dl.append(f'<dt{anchor}><dfn id="{slug}">{e(t)}</dfn></dt><dd>{e(d)}</dd>')
title = "Auction & Reselling Glossary: Buyer's Premium, Reserve, COGS & More"
desc = f"Plain-English auction and reselling glossary with {len(G)} terms, including buyer's premium, reserve, absolute auction, lot, preview, pickup window, COGS, comps and sell-through rate."
body = f'''<section><div class="wrap"><p>{len(G)} common terms you'll see at auctions and when reselling online. New to bidding? Start with <a href="#buyer-s-premium">buyer's premium</a>, <a href="#hammer-price">hammer price</a> and <a href="#pickup-window">pickup window</a>.</p>{az}
<dl class="glossary">{"".join(dl)}</dl>
<div class="callout"><p>Put these terms to work: look up local premiums in the <a href="../auction-houses/">auction house directory</a>, then use the <a href="{CALC}">free max-bid calculator</a>.</p></div>
</div></section>'''
ld = [webpage("glossary/", title, desc), crumbs("glossary/","Glossary"),
 {"@context":"https://schema.org","@type":"DefinedTermSet","name":"Auction and reselling glossary","url":BASE+"/glossary/",
  "hasDefinedTerm":[{"@type":"DefinedTerm","name":t,"description":d,"inDefinedTermSet":BASE+"/glossary/"} for t,d in G]}]
page("glossary/index.html", title, desc, body, ld, hero=("Auction &amp; reselling glossary", "Common auction and reselling terms, explained simply."))
print(len(G), "terms")
