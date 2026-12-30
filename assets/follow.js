// Account-first Follow buttons for the home list, directory table, mobile cards, and map popups.
(function(){
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  var ROOT = (document.getElementById('map-wrap') && document.getElementById('map-wrap').hasAttribute('data-root'))
    ? document.getElementById('map-wrap').getAttribute('data-root') : '../';

  var saved = [], prefs = null, busy = {}, names = {};
  var api = {};
  window.ssFollow = api;

  function isFollowed(id){ return saved.indexOf(id) > -1; }
  api.isFollowed = isFollowed;

  function linkHtml(id, name){
    return '<a class="follow-link" href="' + ROOT + 'alerts/?house=' + encodeURIComponent(id) +
      '" data-follow="' + esc(id) + '" data-name="' + esc(name) + '">Follow<span class="follow-sr"> ' + esc(name) + '</span></a>';
  }
  api.linkHtml = linkHtml;

  function render(){
    [].slice.call(document.querySelectorAll('a.follow-link[data-follow]')).forEach(function(a){
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'follow-btn';
      b.dataset.follow = a.dataset.follow;
      b.dataset.name = a.dataset.name;
      a.parentNode.replaceChild(b, a);
    });
    [].slice.call(document.querySelectorAll('button.follow-btn')).forEach(function(b){
      var id = b.dataset.follow, on = isFollowed(id);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', 'Follow ' + b.dataset.name);
      if (busy[id]) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      b.innerHTML = (on ? 'Following ✓' : '<span aria-hidden="true">☆</span> Follow');
    });
    [].slice.call(document.querySelectorAll('#dir tbody tr[data-house], #cards .hcard[data-house]')).forEach(function(r){
      var id = r.dataset.house, on = isFollowed(id);
      r.classList.toggle('is-followed', on);
      if (r.tagName === 'TR') r.dataset.followed = on ? '1' : '0';
    });
    var ff = document.getElementById('follow-filter');
    if (ff) ff.hidden = !(window.ssAuth && window.ssAuth.getSession());
    document.dispatchEvent(new CustomEvent('followchange'));
  }
  api.render = render;

  function syncFromDb(){
    if (!window.ssAuth || !window.ssAuth.getSession()) {
      saved = [];
      prefs = null;
      render();
      return Promise.resolve();
    }
    return window.ssAuth.ensureSubscriber(false).then(function(sub){
      if (!sub || !sub.id) { saved = []; prefs = null; render(); return; }
      return Promise.all([
        window.ssAuth.api('/rest/v1/followed_houses?select=house_id&subscriber_id=eq.' + encodeURIComponent(sub.id)),
        window.ssAuth.api('/rest/v1/preferences?select=alert_weekly_digest,alert_premium_changes,alert_new_houses,alert_onetime_nearby,frequency&subscriber_id=eq.' + encodeURIComponent(sub.id)).catch(function(){ return []; })
      ]).then(function(res){
        saved = Array.isArray(res[0]) ? res[0].map(function(x){ return x.house_id; }) : [];
        prefs = Array.isArray(res[1]) ? res[1][0] : null;
        render();
      });
    }).catch(function(){
      saved = [];
      prefs = null;
      render();
    });
  }

  if (!document.getElementById('dir') && !document.getElementById('home-list')) return;
  [].slice.call(document.querySelectorAll('[data-follow]')).forEach(function(a){ names[a.dataset.follow] = a.dataset.name; });
  try { JSON.parse(document.getElementById('map-data').textContent).forEach(function(h){ names[h.id] = h.name; }); } catch(e) {}

  document.addEventListener('click', function(e){
    var b = e.target.closest && e.target.closest('button.follow-btn');
    if (!b) return;
    var id = b.dataset.follow;
    var houseName = names[id] || b.dataset.name || 'this auction house';
    if (busy[id]) return;

    if (!window.ssAuth || !window.ssAuth.getSession()) {
      // Signed out: open the account creation / sign-in modal right on this page without navigating.
      var legacy = window.ssAuth ? window.ssAuth.readLegacyFollows() : [];
      var houseIds = [id].concat(legacy).filter(function(x, i, a){ return x && a.indexOf(x) === i; });
      var mapView = typeof window.ssMapView === 'function' ? window.ssMapView() : null;
      if (window.ssAuth) {
        window.ssAuth.openModal({
          title: 'Create a free account to follow ' + houseName,
          subtitle: 'Following a house turns on alerts when fees change or upcoming auctions are posted. No change, no email.',
          pendingAction: { type: 'follow', houseIds: houseIds, primaryId: id, primaryName: houseName, mapView: mapView }
        });
      }
      return;
    }

    busy[id] = true;
    b.setAttribute('aria-disabled', 'true');
    window.ssAuth.ensureSubscriber(true).then(function(sub){
      if (!sub || !sub.id) throw new Error('No subscriber');
      var following = saved.indexOf(id) > -1;
      var sid = encodeURIComponent(sub.id), hid = encodeURIComponent(id);
      var req = following
        ? window.ssAuth.api('/rest/v1/followed_houses?subscriber_id=eq.' + sid + '&house_id=eq.' + hid, { method: 'DELETE' })
        : window.ssAuth.api('/rest/v1/followed_houses', { method: 'POST', body: JSON.stringify({ subscriber_id: sub.id, house_id: id }) })
            .catch(function(err){ if (err.status !== 409) throw err; });
      return req.then(function(){
        if (following) saved = saved.filter(function(x){ return x !== id; });
        else if (saved.indexOf(id) < 0) saved.push(id);
        delete busy[id];
        render();
        if (following) {
          window.ssAuth.showToast('<span>Unfollowed ' + esc(houseName) + '.</span>', 4000);
        } else {
          var prefTxt = window.ssAuth.describePrefsShort(prefs);
          window.ssAuth.showToast(
            '<span>Following ' + esc(houseName) + ' ✓ — alerts: ' + esc(prefTxt) + '</span> ' +
            '<a href="' + esc(ROOT + 'alerts/') + '">Change</a>',
            7000
          );
        }
      });
    }).catch(function(err){
      delete busy[id];
      render();
      if (err && (err.status === 401 || err.status === 403)) {
        window.ssAuth.openModal({
          title: 'Sign in again to follow ' + houseName,
          subtitle: 'Your sign-in session expired. Enter your email to continue.',
          pendingAction: { type: 'follow', houseIds: [id], primaryId: id, primaryName: houseName }
        });
      } else if (window.ssAuth) {
        window.ssAuth.showToast('<span>Could not save that change. Please try again.</span>', 4500);
      }
    });
  });

  render();
  if (window.ssAuth && window.ssAuth.ready) {
    window.ssAuth.ready.then(syncFromDb);
  }
  document.addEventListener('ss:authchange', syncFromDb);
  document.addEventListener('ss:followed', syncFromDb);
})();
