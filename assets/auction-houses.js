(function(){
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
