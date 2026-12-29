#!/usr/bin/env python3
import json, html, os
from build_common import *
e = html.escape
data = json.load(open(os.path.join(ROOT, "data/auction-houses.json")))
H = data["houses"]

from build_home import build_home
build_home(data)

# ---------------- AUCTION HOUSES ----------------
def row(h, i):
    cls = "" if h["verified"] else ' class="unverified"'
    badge = '<span class="badge ok">Checked</span>' if h["verified"] else '<span class="badge">Unverified</span>'
    note = f'<div class="small">{e(h["note"])}</div>' if h.get("note") else ""
    prem = e(h["premium"]) if h["verified"] else f'<strong>{e(h["premium"])}</strong>'
    return f'''<tr{cls} id="h{i}" data-house="{e(h['id'])}" data-state="{h['state']}" data-city="{e(h['city'])}" data-platform="{e(' '.join(h['platforms']))}">
<td class="name">{e(h['name'])}<br>{badge}<br><a class="follow-link" href="../alerts/?house={h['id']}" data-follow="{e(h['id'])}" data-name="{e(h['name'])}">Follow<span class="follow-sr"> {e(h['name'])}</span></a></td>
<td>{e(h['city'])}, {h['state']}</td>
<td>{e(', '.join(h['platforms']))}<div class="small">{e(h['type'])}</div></td>
<td>{prem}{note}</td>
<td>{e(h['schedule'])}</td>
<td>{e(h['pickup'])}</td>
<td><a href="{e(h['website'])}" rel="nofollow noopener" target="_blank">Website</a></td>
<td><a href="{e(h['source'])}" rel="nofollow noopener" target="_blank">Source</a></td>
<td>{e(h['last_verified'])}<br><a href="{CALC}">Max-bid calc</a></td>
</tr>'''
def card(h, i):
    cls = "" if h["verified"] else " unverified"
    badge = '<span class="badge ok">Checked</span>' if h["verified"] else '<span class="badge">Unverified</span>'
    note = f'<p class="small">{e(h["note"])}</p>' if h.get("note") else ""
    return f'''<article class="hcard{cls}" data-house="{e(h['id'])}" data-state="{h['state']}" data-city="{e(h['city'])}" data-platform="{e(' '.join(h['platforms']))}">
<h3>{e(h['name'])}</h3>{badge}<div><a class="follow-link" href="../alerts/?house={h['id']}" data-follow="{e(h['id'])}" data-name="{e(h['name'])}">Follow<span class="follow-sr"> {e(h['name'])}</span></a></div>
<dl><dt>Location</dt><dd>{e(h['city'])}, {h['state']}</dd><dt>Platforms</dt><dd>{e(', '.join(h['platforms']))}</dd><dt>Buyer's premium</dt><dd>{e(h['premium'])}</dd><dt>Schedule</dt><dd>{e(h['schedule'])}</dd><dt>Pickup/shipping</dt><dd>{e(h['pickup'])}</dd><dt>Last verified</dt><dd>{e(h['last_verified'])}</dd></dl>{note}
<p><a href="{e(h['website'])}" rel="nofollow noopener" target="_blank">Website</a> &middot; <a href="{e(h['source'])}" rel="nofollow noopener" target="_blank">Source</a> &middot; <a href="{CALC}">Max-bid calculator</a></p></article>'''

states = ["WA","OR","ID"]
cities = sorted(set(h["city"] for h in H))
plats = sorted(set(p for h in H for p in h["platforms"]))
nv = sum(h["verified"] for h in H)
filters = f'''<form class="filters" id="filters" role="search" aria-label="Filter auction houses">
<div><label for="q">Search</label><input type="search" id="q" placeholder="Name, city, platform or keyword"></div>
<div><label for="st">State</label><select id="st"><option value="">All states</option>{''.join(f'<option value="{s}">{s}</option>' for s in states)}</select></div>
<div><label for="ct">City</label><select id="ct"><option value="">All cities</option>{''.join(f'<option>{e(c)}</option>' for c in cities)}</select></div>
<div><label for="pl">Platform</label><select id="pl"><option value="">All platforms</option>{''.join(f'<option>{e(p)}</option>' for p in plats)}</select></div>
</form>
<div class="follow-filter" id="follow-filter" hidden>
<label><input type="checkbox" id="only-followed"> Show only houses I follow</label>
<p id="pending-follows" hidden><span></span><a href="../alerts/">Finish signing up</a></p>
</div>
<p class="count" id="count" aria-live="polite">Showing {len(H)} auction houses</p>'''
table = '''<div class="tablewrap"><table class="dir" id="dir"><caption class="small" style="text-align:left;padding:10px">Pacific Northwest auction houses. Highlighted rows have details we could not confirm.</caption>
<thead><tr><th scope="col">Name</th><th scope="col">City/State</th><th scope="col">Platforms</th><th scope="col">Buyer's premium</th><th scope="col">Typical schedule</th><th scope="col">Pickup/shipping notes</th><th scope="col">Website</th><th scope="col">Source</th><th scope="col">Last verified</th></tr></thead>
<tbody>''' + "\n".join(row(h,i) for i,h in enumerate(H)) + "</tbody></table></div>"
cards_html = '<div class="cards" id="cards">' + "\n".join(card(h,i) for i,h in enumerate(H)) + "</div>"
import hashlib, base64
def sri(fn):
    return "sha384-" + base64.b64encode(hashlib.sha384(open(os.path.join(ROOT,"assets/leaflet",fn),"rb").read()).digest()).decode()
map_head = "\n".join(f'<link rel="stylesheet" href="../assets/leaflet/{f}" integrity="{sri(f)}" crossorigin="anonymous">' for f in ["leaflet.css","MarkerCluster.css","MarkerCluster.Default.css"])
map_data = json.dumps([{k:h.get(k) for k in ["id","name","city","state","platforms","premium","verified","website","lat","lng","location_precision","street_address"]} for h in H], ensure_ascii=False).replace("<", chr(92)+"u003c")
map_html = f"""<div class="map-wrap" id="map-wrap" hidden>
<h2 style="font-size:1.4rem;margin-bottom:10px">Map of auction houses</h2>
<div id="auction-map" role="region" aria-label="Interactive map of Pacific Northwest auction houses"></div>
<p class="notice" id="map-status" hidden></p>
<p class="map-legend"><span><span class="pin"></span>Street address</span><span><span class="pin pin-approx"></span>Approximate location (city center)</span><span><span class="pin pin-followed">★</span>Followed or saved for alerts</span><span>Use the filters above to narrow the map and table together.</span></p>
</div>
<script type="application/json" id="map-data">{map_data}</script>
<noscript><p class="notice">The interactive map needs JavaScript. All auction houses are listed in the table below.</p></noscript>"""

body = f'''<section><div class="wrap">
<p>This directory lists {len(H)} auction houses and surplus programs in Washington, Oregon and Idaho that resellers buy from, including sellers on HiBid, Proxibid, GovDeals and Public Surplus. Buyer's premiums and schedules change from sale to sale, so check the current auction terms before you bid. {nv} entries have a premium we could confirm from the auction house or its listing; {len(H)-nv} are marked <span class="badge">Unverified</span>.</p>
{filters}
{map_html}
{table}
{cards_html}
<div class="callout"><h3 style="margin-top:0">Turn a premium into a max bid</h3><p>Enter the buyer's premium from the table into the <a href="{CALC}">free auction max-bid calculator</a> along with sales tax and your expected resale price.</p></div>
<h2>How to read this table</h2>
<ul>
<li><strong>Buyer's premium</strong> is added to your winning bid. Some houses charge less if you pay cash or check, and some add card or online-bidding fees.</li>
<li><strong>Typical schedule</strong> is based on listings seen in late December 2026. Auction days move around holidays.</li>
<li><strong>Government surplus</strong> premiums are set by each agency and listing, so those rows are marked unverified.</li>
</ul>
<p class="small">Know of a missing auction house or a detail that changed? Details come from each auction house's own site or listing, linked in the Source column. Nothing here was copied from Google Maps.</p>
</div></section>'''
items = []
for i,h in enumerate(H):
    lb = {"@type":"LocalBusiness","name":h["name"],"url":h["website"],"address":{"@type":"PostalAddress","addressLocality":h["city"],"addressRegion":h["state"],"addressCountry":"US"}}
    items.append({"@type":"ListItem","position":i+1,"item":lb})
ld = [webpage("auction-houses/","PNW auction house directory",""), crumbs("auction-houses/","Auction Houses"),
      {"@context":"https://schema.org","@type":"ItemList","name":"Pacific Northwest auction houses for resellers","numberOfItems":len(H),"itemListOrder":"https://schema.org/ItemListUnordered","itemListElement":items}]
js = '<script src="../data/alerts-config.js"></script><script src="../assets/follow.js"></script><script src="../assets/auction-houses.js"></script>' + ''.join('<script src="../assets/leaflet/'+f+'" integrity="'+sri(f)+'" crossorigin="anonymous"></script>' for f in ["leaflet.js","leaflet.markercluster.js"]) + '<script src="../assets/auction-map.js"></script>'
title = "Washington, Oregon & Idaho Auction Houses: Buyer's Premium List"
desc = "Washington auction houses buyer's premium list, plus Oregon and Idaho: compare PNW auction houses on HiBid, Proxibid, GovDeals and Public Surplus by state and city."
page("auction-houses/index.html", title, desc, body, ld, hero=("Pacific Northwest auction house directory", "Buyer's premiums, schedules and pickup notes for auction houses in WA, OR and ID."), extra_js=js, extra_head=map_head)

open(os.path.join(ROOT,"assets/auction-houses.js"),"w").write(r"""(function(){
  var q=document.getElementById('q'), st=document.getElementById('st'), ct=document.getElementById('ct'), pl=document.getElementById('pl');
  var rows=[].slice.call(document.querySelectorAll('#dir tbody tr'));
  var cards=[].slice.call(document.querySelectorAll('#cards .hcard'));
  var count=document.getElementById('count');
  var only=document.getElementById('only-followed'), lastShown='';
  var ff=document.getElementById('follow-filter'); if(ff)ff.hidden=false;
  function apply(){
    var term=(q.value||'').trim().toLowerCase(), n=0;
    rows.forEach(function(r,i){
      var ok=(!only||!only.checked||(window.ssFollow&&window.ssFollow.isFollowed(r.dataset.house)))&&(!st.value||r.dataset.state===st.value)&&(!ct.value||r.dataset.city===ct.value)&&(!pl.value||r.dataset.platform.indexOf(pl.value)>-1)&&(!term||r.textContent.toLowerCase().indexOf(term)>-1);
      r.hidden=!ok; if(cards[i]) cards[i].hidden=!ok; if(ok) n++;
    });
    count.textContent='Showing '+n+' of '+rows.length+' auction houses';
    lastShown=rows.map(function(r){return r.hidden?'0':'1';}).join('');
    document.dispatchEvent(new CustomEvent('auctionfilter'));
  }
  [q,st,ct,pl].forEach(function(el){el.addEventListener('input',apply);el.addEventListener('change',apply);});
  if(only)only.addEventListener('change',apply);
  document.addEventListener('followchange',function(){
    if(!only||!only.checked)return;
    var term=(q.value||'').trim().toLowerCase();
    var next=rows.map(function(r){
      var ok=window.ssFollow.isFollowed(r.dataset.house)&&(!st.value||r.dataset.state===st.value)&&(!ct.value||r.dataset.city===ct.value)&&(!pl.value||r.dataset.platform.indexOf(pl.value)>-1)&&(!term||r.textContent.toLowerCase().indexOf(term)>-1);
      return ok?'1':'0';
    }).join('');
    if(next!==lastShown)apply();
  });
  try{
    var near=new URLSearchParams(location.search).get('near');
    if(near&&!/^\d{5}/.test(near)){
      var want=near.split(',')[0].trim().toLowerCase();
      for(var ci=0;ci<ct.options.length;ci++){if(ct.options[ci].value.split(' (')[0].toLowerCase()===want){ct.value=ct.options[ci].value;break;}}
    }
  }catch(e){}
  document.getElementById('filters').addEventListener('submit',function(ev){ev.preventDefault();});
  // If data/auction-houses.json loads, confirm it matches; the static table stays as the SEO fallback.
  if (window.fetch) fetch('../data/auction-houses.json').then(function(r){return r.ok?r.json():null;}).then(function(d){
    if(d&&d.houses&&d.houses.length!==rows.length) console.warn('auction-houses.json has '+d.houses.length+' entries; table has '+rows.length);
  }).catch(function(){});
  apply();
})();
""")
print("home + directory done")
