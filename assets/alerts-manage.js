// Manage-alerts page. Uses Supabase magic-link auth (implicit flow: tokens arrive in the URL hash).
(function(){
  var cfg = window.ALERTS_CONFIG || {};
  var live = !!(cfg.enabled && cfg.supabaseUrl && cfg.supabaseAnonKey);
  var soon = document.getElementById('alerts-soon');
  var login = document.getElementById('manage-login');
  var editor = document.getElementById('manage-editor');
  var msg = document.getElementById('manage-status');
  function say(t){ msg.hidden=false; msg.textContent=t; }
  if (!live) {
    soon.hidden = false;
    login.querySelectorAll('input,button').forEach(function(el){ el.disabled = true; });
    login.addEventListener('submit', function(e){ e.preventDefault(); });
    return;
  }
  var base = cfg.supabaseUrl.replace(/\/$/, '');
  var KEY = 'ss_alerts_session';
  function session(){ try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch(e){ return null; } }
  // Capture tokens from the magic link, then remove them from the address bar.
  if (location.hash.indexOf('access_token=') > -1) {
    var h = new URLSearchParams(location.hash.slice(1));
    sessionStorage.setItem(KEY, JSON.stringify({ access_token: h.get('access_token') }));
    history.replaceState(null, '', location.pathname);
  }
  // Show an error when a sign-in link has expired or is invalid.
  if (/(?:^#|&)error=/.test(location.hash)) {
    history.replaceState(null, '', location.pathname);
    say('This sign-in link is invalid or has expired. Please request a new one.');
  }
  function api(path, opts){
    opts = opts || {};
    var s = session();
    opts.headers = Object.assign({ 'apikey': cfg.supabaseAnonKey, 'Authorization': 'Bearer ' + (s ? s.access_token : cfg.supabaseAnonKey), 'Content-Type': 'application/json' }, opts.headers || {});
    return fetch(base + path, opts).then(function(r){ if (!r.ok) throw new Error('HTTP ' + r.status); return r.status === 204 ? null : r.json(); });
  }
  login.addEventListener('submit', function(e){
    e.preventDefault();
    var email = document.getElementById('manage-email').value.trim();
    if (!email) return;
    var redirectTo = 'https://reselling.shippityshop.com/alerts/manage/';
    fetch(base + '/auth/v1/otp?redirect_to=' + encodeURIComponent(redirectTo), { method: 'POST', headers: { 'apikey': cfg.supabaseAnonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, create_user: false }) })
      .then(function(){ say('If that email has alerts set up, a sign-in link is on its way.'); })
      .catch(function(){ say('Could not send the link. Please try again later.'); });
  });
  if (!session()) { login.hidden = false; return; }
  login.hidden = true; editor.hidden = false;
  var pref = { 'Prefer': 'return=representation' };
  Promise.all([
    api('/rest/v1/subscribers?select=id,email,status'),
    api('/rest/v1/preferences?select=*'),
    api('/rest/v1/followed_houses?select=house_id')
  ]).then(function(res){
    var sub = res[0][0], p = res[1][0] || {};
    if (!sub) { say('No alerts are set up for this account.'); return; }
    document.getElementById('m-email').textContent = sub.email;
    document.getElementById('m-zip').value = p.zip || '';
    document.getElementById('m-radius').value = p.radius_miles == null ? 'anywhere' : String(p.radius_miles);
    ['WA','OR','ID'].forEach(function(s){ document.getElementById('m-st-' + s).checked = (p.states || []).indexOf(s) > -1; });
    ['premium_changes','new_houses','weekly_digest','new_content'].forEach(function(k){ document.getElementById('m-' + k).checked = !!p['alert_' + k]; });
    document.getElementById('m-frequency').value = p.frequency || 'weekly';
    editor.dataset.sub = sub.id;
    editor.dataset.houses = res[2].map(function(x){ return x.house_id; }).join(',');
    var list = document.getElementById('m-houses');
    var ids = res[2].map(function(x){ return x.house_id; });
    list.textContent = ids.length ? 'You follow ' + ids.length + ' auction house' + (ids.length === 1 ? '' : 's') + '.' : 'You are not following any specific auction houses.';
    if (ids.length) {
      fetch('../../data/auction-houses.json').then(function(r){ return r.json(); }).then(function(d){
        var names = d.houses.filter(function(h){ return ids.indexOf(h.id) > -1; }).map(function(h){ return h.name; });
        if (names.length) list.textContent = 'Following: ' + names.join(', ');
      }).catch(function(){});
    }
    editor.dispatchEvent(new Event('alerts:update'));
  }).catch(function(){ say('Could not load your alerts. Try requesting a new sign-in link.'); });

  editor.addEventListener('submit', function(e){
    e.preventDefault();
    var zip = document.getElementById('m-zip').value.trim();
    if (zip && !/^\d{5}$/.test(zip)) { say('Please enter a 5-digit ZIP code.'); return; }
    var body = {
      zip: zip || null,
      radius_miles: document.getElementById('m-radius').value === 'anywhere' ? null : parseInt(document.getElementById('m-radius').value, 10),
      states: ['WA','OR','ID'].filter(function(s){ return document.getElementById('m-st-' + s).checked; }),
      alert_premium_changes: document.getElementById('m-premium_changes').checked,
      alert_new_houses: document.getElementById('m-new_houses').checked,
      alert_weekly_digest: document.getElementById('m-weekly_digest').checked,
      alert_new_content: document.getElementById('m-new_content').checked,
      frequency: document.getElementById('m-frequency').value
    };
    // lat/lng are re-derived server-side from the ZIP by a trigger/function; see backend/schema.sql.
    api('/rest/v1/preferences?subscriber_id=eq.' + editor.dataset.sub, { method: 'PATCH', headers: pref, body: JSON.stringify(body) })
      .then(function(){ say('Saved.'); }).catch(function(){ say('Could not save. Please try again.'); });
  });
  document.getElementById('m-delete').addEventListener('click', function(){
    if (!confirm('Delete your email and all alert settings? This cannot be undone.')) return;
    api('/rest/v1/rpc/delete_my_subscription', { method: 'POST', body: '{}' })
      .then(function(){ sessionStorage.removeItem(KEY); editor.hidden = true; say('Your alerts and email have been deleted.'); })
      .catch(function(){ say('Could not delete. Please try again.'); });
  });
})();
