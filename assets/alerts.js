// Unified account-first Alerts page (/alerts/).
// Signed out: explains alerts and opens the sign-in modal.
// Signed in: loads and edits followed houses + preferences directly under RLS.
(function(){
  var cfg = window.ALERTS_CONFIG || {};
  var live = !!(cfg.enabled && cfg.supabaseUrl && cfg.supabaseAnonKey);
  var signedOutBox = document.getElementById('alerts-signed-out');
  var editor = document.getElementById('alerts-editor');
  var statusEl = document.getElementById('alert-status');
  var signinBtn = document.getElementById('alerts-signin-btn');
  var signoutBtn = document.getElementById('m-signout');
  var chipsWrap = document.getElementById('m-houses-chips');
  var chipsList = document.getElementById('m-houses-list');
  var chipsEmpty = document.getElementById('m-houses-empty');
  var addSel = document.getElementById('m-add-house');
  var addBtn = document.getElementById('m-add-house-btn');

  var houseCatalog = [];
  var houseNames = {};
  var followedIds = [];
  var currentSub = null;

  function say(text, isErr){
    if (!statusEl) return;
    statusEl.hidden = !text;
    statusEl.textContent = text || '';
    statusEl.className = 'notice' + (isErr ? ' draft' : '');
  }

  // Load house catalog for friendly names + add-house dropdown
  var housesReady = fetch('../data/auction-houses.json').then(function(r){ return r.json(); }).then(function(d){
    houseCatalog = (d && d.houses) || [];
    houseCatalog.forEach(function(h){ houseNames[h.id] = h.name + ' (' + h.city + ', ' + h.state + ')'; });
    if (addSel) {
      addSel.innerHTML = '<option value="">Choose an auction house to follow...</option>' +
        houseCatalog.map(function(h){
          return '<option value="' + window.ssAuth.esc(h.id) + '">' + window.ssAuth.esc(h.name + ' — ' + h.city + ', ' + h.state) + '</option>';
        }).join('');
    }
  }).catch(function(){});

  // Public "One-time auctions found this week" preview list (read-only)
  var otList = document.getElementById('onetime-list');
  if (otList && live) {
    var today = new Date().toISOString().slice(0, 10);
    fetch(cfg.supabaseUrl.replace(/\/$/, '') +
      '/rest/v1/area_auctions?select=seller,title,city,state,end_date,auction_type,lot_count,catalog_url&is_regular_house=eq.false&or=(end_date.is.null,end_date.gte.' + today + ')&order=end_date.asc.nullslast&limit=25',
      { headers: { 'apikey': cfg.supabaseAnonKey } })
      .then(function(r){ return r.ok ? r.json() : []; })
      .then(function(rows){
        if (!Array.isArray(rows) || !rows.length) {
          otList.innerHTML = '<p class="hint">No upcoming non-directory one-time auctions listed right now. The daily sweep runs every morning at 5:00 AM PT.</p>';
          return;
        }
        var labels = { estate:'Estate', liquidation:'Liquidation', vehicles_equipment:'Vehicles/Equip', restaurant:'Restaurant', tools:'Tools', other:'Auction' };
        otList.innerHTML = '<ul style="padding-left:18px;margin:8px 0">' + rows.map(function(a){
          var loc = a.city ? (a.city + ', ' + a.state) : a.state;
          var meta = [labels[a.auction_type] || 'Auction', loc, a.end_date ? ('Closes ' + a.end_date) : '', a.lot_count ? (a.lot_count + ' lots') : ''].filter(Boolean).join(' · ');
          return '<li style="margin:0 0 8px"><a href="' + window.ssAuth.esc(a.catalog_url) + '" target="_blank" rel="nofollow noopener"><strong>' +
            window.ssAuth.esc(a.seller + ': ' + a.title) + '</strong></a><br><span class="small">' + window.ssAuth.esc(meta) + '</span></li>';
        }).join('') + '</ul>';
      }).catch(function(){ otList.innerHTML = '<p class="hint">Could not load the live auction list right now.</p>'; });
  }

  if (signinBtn) {
    signinBtn.addEventListener('click', function(){
      var qs = new URLSearchParams(location.search);
      var houseParam = (qs.get('house') || '').split(',').map(function(x){ return x.trim(); }).filter(Boolean);
      var opts = {
        title: 'Sign in or create a free account',
        subtitle: 'Verify your email once to follow auction houses and manage your alerts from any device.'
      };
      if (houseParam.length) {
        opts.pendingAction = { type: 'follow', houseIds: houseParam, primaryId: houseParam[0], primaryName: houseNames[houseParam[0]] || houseParam[0] };
      }
      window.ssAuth.openModal(opts);
    });
  }

  if (signoutBtn) {
    signoutBtn.addEventListener('click', function(){
      window.ssAuth.signOut();
      say('');
    });
  }

  function renderFollowedChips(){
    if (!chipsList || !editor) return;
    editor.dataset.houses = followedIds.join(',');
    chipsList.innerHTML = '';
    if (!followedIds.length) {
      if (chipsEmpty) chipsEmpty.hidden = false;
    } else {
      if (chipsEmpty) chipsEmpty.hidden = true;
      followedIds.forEach(function(hid){
        var li = document.createElement('li');
        var span = document.createElement('span');
        span.textContent = houseNames[hid] || hid;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Unfollow ' + (houseNames[hid] || hid));
        btn.textContent = '×';
        btn.addEventListener('click', function(){ unfollowHouse(hid); });
        li.appendChild(span);
        li.appendChild(btn);
        chipsList.appendChild(li);
      });
    }
    editor.dispatchEvent(new Event('alerts:update'));
  }

  function followHouse(hid){
    if (!currentSub || !hid || followedIds.indexOf(hid) > -1) return;
    window.ssAuth.api('/rest/v1/followed_houses', {
      method: 'POST',
      body: JSON.stringify({ subscriber_id: currentSub.id, house_id: hid })
    }).catch(function(err){ if (err.status !== 409) throw err; })
      .then(function(){
        if (followedIds.indexOf(hid) < 0) followedIds.push(hid);
        renderFollowedChips();
        if (addSel) addSel.value = '';
        say('Now following ' + (houseNames[hid] || hid) + '.');
      }).catch(function(){ say('Could not follow that house. Please try again.', true); });
  }

  function unfollowHouse(hid){
    if (!currentSub || !hid) return;
    window.ssAuth.api('/rest/v1/followed_houses?subscriber_id=eq.' + encodeURIComponent(currentSub.id) + '&house_id=eq.' + encodeURIComponent(hid), {
      method: 'DELETE'
    }).then(function(){
      followedIds = followedIds.filter(function(x){ return x !== hid; });
      renderFollowedChips();
      say('Unfollowed ' + (houseNames[hid] || hid) + '.');
    }).catch(function(){ say('Could not unfollow that house. Please try again.', true); });
  }

  if (addBtn && addSel) {
    addBtn.addEventListener('click', function(){
      if (addSel.value) followHouse(addSel.value);
    });
  }

  var motCb = document.getElementById('m-onetime_nearby');
  var motOpts = document.getElementById('m-onetime-opts');
  function syncMot(){ if (motCb && motOpts) motOpts.hidden = !motCb.checked; }
  if (motCb) motCb.addEventListener('change', syncMot);

  function loadEditor(){
    if (!window.ssAuth || !window.ssAuth.getSession()) {
      currentSub = null;
      if (signedOutBox) signedOutBox.hidden = false;
      if (editor) editor.hidden = true;
      return;
    }
    if (signedOutBox) signedOutBox.hidden = true;
    if (editor) editor.hidden = false;
    Promise.all([
      housesReady,
      window.ssAuth.ensureSubscriber(false)
    ]).then(function(res){
      var sub = res[1];
      if (!sub || !sub.id) throw new Error('No subscriber');
      currentSub = sub;
      return Promise.all([
        window.ssAuth.api('/rest/v1/preferences?select=*&subscriber_id=eq.' + encodeURIComponent(sub.id)),
        window.ssAuth.api('/rest/v1/followed_houses?select=house_id&subscriber_id=eq.' + encodeURIComponent(sub.id))
      ]);
    }).then(function(res){
      var p = (Array.isArray(res[0]) && res[0][0]) || {};
      followedIds = Array.isArray(res[1]) ? res[1].map(function(x){ return x.house_id; }) : [];
      document.getElementById('m-email').textContent = currentSub.email;
      document.getElementById('m-zip').value = p.zip || '';
      document.getElementById('m-radius').value = p.radius_miles == null ? 'anywhere' : String(p.radius_miles);
      ['WA','OR','ID'].forEach(function(s){
        var el = document.getElementById('m-st-' + s);
        if (el) el.checked = (p.states || ['WA','OR','ID']).indexOf(s) > -1;
      });
      ['premium_changes','new_houses','weekly_digest','onetime_nearby','new_content'].forEach(function(k){
        var el = document.getElementById('m-' + k);
        if (el) el.checked = !!p['alert_' + k];
      });
      syncMot();
      ['estate','liquidation','vehicles_equipment','restaurant','tools','other'].forEach(function(t){
        var el = document.getElementById('m-ot-' + t);
        if (el) el.checked = (p.onetime_types || []).indexOf(t) > -1;
      });
      var mreg = document.getElementById('m-onetime_include_regular');
      if (mreg) mreg.checked = !!p.onetime_include_regular;
      var mkw = document.getElementById('m-onetime_keywords');
      if (mkw) mkw.value = (p.onetime_keywords || []).join(', ');
      document.getElementById('m-frequency').value = p.frequency || 'weekly';
      if (currentSub.status === 'unsubscribed') {
        say('Your alerts are currently paused (unsubscribed). Click "Save alert settings" below to resume them.');
      }
      renderFollowedChips();
      // If arrived with ?house=... while signed in, follow it too.
      var qs = new URLSearchParams(location.search);
      var hp = (qs.get('house') || '').split(',').map(function(x){ return x.trim(); }).filter(Boolean);
      if (hp.length) {
        qs.delete('house');
        var r = qs.toString();
        history.replaceState(null, '', location.pathname + (r ? '?' + r : ''));
        hp.forEach(function(h){ if (followedIds.indexOf(h) < 0) followHouse(h); });
      }
    }).catch(function(){
      say('Could not load your alert settings. Try signing in again.', true);
    });
  }

  if (editor) {
    editor.addEventListener('submit', function(e){
      e.preventDefault();
      if (!currentSub) return;
      var zip = document.getElementById('m-zip').value.trim();
      if (zip && !/^\d{5}$/.test(zip)) { say('Please enter a 5-digit ZIP code.', true); return; }
      var states = ['WA','OR','ID'].filter(function(s){ return document.getElementById('m-st-' + s).checked; });
      if (!states.length) { say('Select at least one state (WA, OR, or ID).', true); return; }
      var body = {
        zip: zip || null,
        radius_miles: document.getElementById('m-radius').value === 'anywhere' ? null : parseInt(document.getElementById('m-radius').value, 10),
        states: states,
        alert_premium_changes: document.getElementById('m-premium_changes').checked,
        alert_new_houses: document.getElementById('m-new_houses').checked,
        alert_weekly_digest: document.getElementById('m-weekly_digest').checked,
        alert_onetime_nearby: !!(motCb && motCb.checked),
        onetime_include_regular: !!(motCb && motCb.checked && document.getElementById('m-onetime_include_regular') && document.getElementById('m-onetime_include_regular').checked),
        onetime_types: ['estate','liquidation','vehicles_equipment','restaurant','tools','other'].filter(function(t){ var el = document.getElementById('m-ot-' + t); return !!(el && el.checked); }),
        onetime_keywords: (document.getElementById('m-onetime_keywords') ? document.getElementById('m-onetime_keywords').value : '').split(',').map(function(x){ return x.trim().toLowerCase(); }).filter(function(x){ return x.length >= 2 && x.length <= 40; }).slice(0, 20),
        alert_new_content: document.getElementById('m-new_content').checked,
        frequency: document.getElementById('m-frequency').value
      };
      var btn = document.getElementById('m-save-btn');
      if (btn) btn.disabled = true;
      say('Saving...');
      window.ssAuth.ensureSubscriber(true).then(function(sub){
        currentSub = sub;
        return window.ssAuth.api('/rest/v1/preferences?subscriber_id=eq.' + encodeURIComponent(sub.id), {
          method: 'PATCH',
          headers: { 'Prefer': 'return=representation' },
          body: JSON.stringify(body)
        });
      }).then(function(){
        if (btn) btn.disabled = false;
        say('Saved ✓ — your alert settings are updated across all your devices.');
      }).catch(function(){
        if (btn) btn.disabled = false;
        say('Could not save your settings. Please try again.', true);
      });
    });

    var delBtn = document.getElementById('m-delete');
    if (delBtn) {
      delBtn.addEventListener('click', function(){
        if (!confirm('Delete your email, followed houses, and all alert settings? This cannot be undone.')) return;
        window.ssAuth.api('/rest/v1/rpc/delete_my_subscription', { method: 'POST', body: '{}' })
          .then(function(){
            window.ssAuth.signOut();
            say('Your alerts and email have been deleted.');
          })
          .catch(function(){ say('Could not delete your account right now. Please try again.', true); });
      });
    }
  }

  if (window.ssAuth && window.ssAuth.ready) {
    window.ssAuth.ready.then(loadEditor);
  }
  document.addEventListener('ss:authchange', loadEditor);
  document.addEventListener('ss:followed', loadEditor);
})();
