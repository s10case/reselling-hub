(function(){
  var cfg = window.ALERTS_CONFIG || {};
  var live = !!(cfg.enabled && cfg.supabaseUrl && cfg.supabaseAnonKey);
  var form = document.getElementById('alert-form');
  var status = document.getElementById('alert-status');
  var banner = document.getElementById('alerts-soon');
  function show(msg, isErr){ status.hidden=false; status.textContent=msg; status.className='notice'+(isErr?' draft':''); }
  if (!live) {
    if (banner) banner.hidden = false;
    if (form) {
      form.querySelectorAll('input,select,button').forEach(function(el){ el.disabled = true; });
      form.setAttribute('aria-disabled','true');
      form.addEventListener('submit', function(ev){ ev.preventDefault(); });
    }
  }
  // Load auction houses for the multi-select (works in preview mode too, but disabled when not live).
  var sel = document.getElementById('houses');
  var params = new URLSearchParams(location.search);
  var prefill = [];
  params.getAll('house').forEach(function(v){ v.split(',').forEach(function(x){ if (x && prefill.indexOf(x) < 0) prefill.push(x); }); });
  var PKEY = 'shippityshop-pending-follows';
  function readPending(){
    try { var v = JSON.parse(localStorage.getItem(PKEY) || '[]'); return Array.isArray(v) ? v.filter(function(x){ return typeof x === 'string'; }) : []; }
    catch (e) { return []; }
  }
  function writePending(list){
    try { if (list.length) localStorage.setItem(PKEY, JSON.stringify(list)); else localStorage.removeItem(PKEY); } catch (e) {}
  }
  var chipsBox = document.getElementById('selected-houses');
  var chips = document.getElementById('selected-house-chips');
  var byId = {};
  function selectedIds(){
    return sel ? Array.prototype.filter.call(sel.options, function(o){ return o.selected && o.value; }).map(function(o){ return o.value; }) : [];
  }
  function syncUrl(removeId, clearAll){
    if (!window.history || !history.replaceState) return;
    var u = new URL(location.href);
    if (clearAll) u.searchParams.delete('house');
    else if (removeId && u.searchParams.has('house')) {
      var left = [];
      u.searchParams.getAll('house').forEach(function(v){ v.split(',').forEach(function(x){ if (x && x !== removeId && left.indexOf(x) < 0) left.push(x); }); });
      if (left.length) u.searchParams.set('house', left.join(',')); else u.searchParams.delete('house');
    }
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }
  function renderChips(){
    if (!chips || !chipsBox) return;
    var ids = selectedIds();
    chips.innerHTML = '';
    ids.forEach(function(id, idx){
      var h = byId[id]; if (!h) return;
      var li = document.createElement('li');
      var name = document.createElement('span'); name.textContent = h.name;
      var rm = document.createElement('button'); rm.type = 'button';
      rm.textContent = '×'; rm.setAttribute('aria-label', 'Remove ' + h.name);
      rm.addEventListener('click', function(){
        Array.prototype.forEach.call(sel.options, function(o){ if (o.value === id) o.selected = false; });
        writePending(readPending().filter(function(x){ return x !== id; }));
        syncUrl(id, false);
        renderChips();
        if (form) form.dispatchEvent(new Event('alerts:update'));
        document.getElementById('chips-status').textContent = 'Removed ' + h.name + '.';
        var next = chips.querySelectorAll('button');
        if (next.length) next[Math.min(idx, next.length - 1)].focus();
        else { var link = chipsBox.querySelector('a'); chipsBox.hidden = false; if (link) link.focus(); }
      });
      li.appendChild(name); li.appendChild(rm); chips.appendChild(li);
    });
    chipsBox.hidden = !ids.length;
    var note = document.getElementById('prefill-note');
    if (note) note.hidden = true;
  }
  if (sel && window.fetch) {
    fetch('../data/auction-houses.json').then(function(r){ return r.json(); }).then(function(d){
      var order = {WA:0, OR:1, ID:2};
      var houses = d.houses.slice().sort(function(a,b){ return (order[a.state]-order[b.state]) || a.name.localeCompare(b.name); });
      var chosen = readPending().concat(prefill);
      sel.innerHTML = '';
      houses.forEach(function(h){
        byId[h.id] = h;
        var o = document.createElement('option');
        o.value = h.id; o.textContent = h.name + ' — ' + h.city + ', ' + h.state;
        if (chosen.indexOf(h.id) > -1) o.selected = true;
        sel.appendChild(o);
      });
      sel.disabled = !live;
      renderChips();
      if (form) form.dispatchEvent(new Event('alerts:update'));
    }).catch(function(){});
    sel.addEventListener('change', function(){
      var ids = selectedIds();
      var pending = readPending();
      pending.forEach(function(id){ if (byId[id] && ids.indexOf(id) < 0) syncUrl(id, false); });
      writePending(pending.filter(function(id){ return !byId[id] || ids.indexOf(id) > -1; }));
      renderChips();
    });
    if (form) form.addEventListener('reset', function(){ setTimeout(renderChips, 0); });
  }
  var otCb = document.getElementById('a-onetime'), otOpts = document.getElementById('onetime-opts');
  if (otCb && otOpts) {
    var syncOt = function(){ otOpts.hidden = !otCb.checked; };
    otCb.addEventListener('change', syncOt);
    syncOt();
  }
  // Load "One-time auctions across the PNW this week" when live
  var otSec = document.getElementById('onetime-this-week'), otList = document.getElementById('ot-week-list');
  if (live && otSec && otList && window.fetch) {
    var today = new Date().toISOString().slice(0, 10);
    var in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/area_auctions?select=seller,title,city,state,end_date,catalog_url,auction_type&end_date=gte.' + today + '&end_date=lte.' + in7 + '&is_regular_house=eq.false&order=end_date.asc&limit=40', {
      headers: { 'apikey': cfg.supabaseAnonKey, 'Authorization': 'Bearer ' + cfg.supabaseAnonKey }
    }).then(function(r){ return r.ok ? r.json() : []; }).then(function(rows){
      if (!rows || !rows.length) return;
      otSec.hidden = false;
      function draw(st){
        otList.innerHTML = '';
        var filtered = st === 'ALL' ? rows : rows.filter(function(x){ return x.state === st; });
        if (!filtered.length) { var li = document.createElement('li'); li.textContent = 'No one-time auctions closing in the next 7 days in ' + st + '.'; otList.appendChild(li); return; }
        filtered.slice(0, 18).forEach(function(a){
          var li = document.createElement('li'); li.style.marginBottom = '8px';
          var link = document.createElement('a'); link.href = a.catalog_url; link.target = '_blank'; link.rel = 'noopener';
          link.textContent = a.seller + ': ' + a.title;
          var meta = document.createElement('span'); meta.className = 'hint';
          meta.textContent = ' — ' + (a.city ? a.city + ', ' : '') + a.state + (a.end_date ? ' · Closes ' + a.end_date : '');
          li.appendChild(link); li.appendChild(meta); otList.appendChild(li);
        });
      }
      draw('ALL');
      var bar = document.getElementById('ot-state-filter');
      if (bar) bar.addEventListener('click', function(ev){
        var b = ev.target && ev.target.closest && ev.target.closest('button[data-st]');
        if (!b) return;
        bar.querySelectorAll('button').forEach(function(x){ x.style.background = x === b ? '' : '#eef2f9'; x.style.color = x === b ? '' : 'var(--navy)'; });
        draw(b.getAttribute('data-st'));
      });
    }).catch(function(){});
  }
  if (!live || !form) return;

  form.addEventListener('submit', function(ev){
    ev.preventDefault();
    var fd = new FormData(form);
    var email = (fd.get('email') || '').trim();
    if (!email) { show('Please enter your email address.', true); return; }
    if (!fd.get('consent')) { show('Please confirm you want to receive the alerts you selected.', true); return; }
    var loc = (fd.get('location') || '').trim();
    if (loc && loc.length > 200) { show('Please shorten the ZIP or address.', true); return; }
    var payload = {
      email: email,
      zip: loc || null,
      radius_miles: fd.get('radius') === 'anywhere' ? null : parseInt(fd.get('radius'), 10),
      states: fd.getAll('states'),
      house_ids: fd.getAll('houses'),
      alert_premium_changes: fd.get('alert_premium_changes') === 'on',
      alert_new_houses: fd.get('alert_new_houses') === 'on',
      alert_weekly_digest: fd.get('alert_weekly_digest') === 'on',
      alert_onetime_nearby: fd.get('alert_onetime_nearby') === 'on',
      onetime_include_regular: fd.get('alert_onetime_nearby') === 'on' && fd.get('onetime_include_regular') === 'on',
      onetime_types: fd.getAll('onetime_types'),
      onetime_keywords: (fd.get('onetime_keywords') || '').split(',').map(function(x){ return x.trim(); }).filter(Boolean),
      alert_new_content: fd.get('alert_new_content') === 'on',
      frequency: fd.get('frequency'),
      website: fd.get('website') || ''   // honeypot
    };
    if (!payload.alert_premium_changes && !payload.alert_new_houses && !payload.alert_weekly_digest && !payload.alert_onetime_nearby && !payload.alert_new_content) { show('Choose at least one alert type.', true); return; }
    var btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    fetch(cfg.supabaseUrl.replace(/\/$/, '') + '/functions/v1/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': cfg.supabaseAnonKey, 'Authorization': 'Bearer ' + cfg.supabaseAnonKey },
      body: JSON.stringify(payload)
    }).then(function(r){ return r.json().then(function(j){ return { ok: r.ok, j: j }; }); })
      .then(function(res){
        if (res.ok) {
          writePending([]);
          syncUrl(null, true);
          Array.prototype.forEach.call(sel ? sel.options : [], function(o){ o.selected = false; o.defaultSelected = false; });
          form.reset();
          renderChips();
          form.dispatchEvent(new Event('alerts:update'));
 show('Check your email and click the confirmation link. You will not get any alerts until you confirm.'); }
        else { show((res.j && res.j.error) || 'Something went wrong. Please try again later.', true); btn.disabled = false; }
      }).catch(function(){ show('Something went wrong. Please try again later.', true); btn.disabled = false; });
  });
})();
