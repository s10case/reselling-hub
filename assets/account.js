// Shared passwordless account session, header menu, sign-in modal, cross-tab sync, and area helper.
(function(){
  var SIGNIN_CODE_LENGTH = 6;
  var SIGNIN_CODE_LABEL = SIGNIN_CODE_LENGTH + '-digit code';
  function cleanCode(v){ return String(v == null ? '' : v).replace(/[^0-9]/g, '').slice(0, SIGNIN_CODE_LENGTH); }
  function renderCodeCopy(){
    document.querySelectorAll('[data-ss-signin-code]').forEach(function(el){ el.textContent = SIGNIN_CODE_LABEL; });
  }
  var cfg = window.ALERTS_CONFIG || {};
  var live = !!(cfg.enabled && cfg.supabaseUrl && cfg.supabaseAnonKey);
  var base = live ? cfg.supabaseUrl.replace(/\/$/, '') : '';
  var SESS_KEY = 'ss_auth_session_v1';
  var LEGACY_SESS_KEY = 'ss_alerts_session';
  var LEGACY_FOLLOWS_KEY = 'shippityshop-pending-follows';
  var PENDING_KEY = 'ss_pending_action_v1';
  var WAITING_KEY = 'ss_auth_waiting_v1';
  var CLAIMED_KEY = 'ss_auth_claimed_v1';
  var CONSENT_TEXT = 'Signed in with email to receive ShippityShop auction house alerts.';

  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }

  function getRoot(){
    var brand = document.querySelector('header a.brand');
    if (brand) {
      var href = brand.getAttribute('href') || '';
      if (href === '' || href === './') return '';
      if (href.slice(-1) === '/') return href;
    }
    var mw = document.getElementById('map-wrap');
    if (mw && mw.hasAttribute('data-root')) return mw.getAttribute('data-root');
    return '';
  }

  function readSession(){
    try {
      var raw = localStorage.getItem(SESS_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && s.access_token) return s;
      }
      var leg = sessionStorage.getItem(LEGACY_SESS_KEY);
      if (leg) {
        var ls = JSON.parse(leg);
        if (ls && ls.access_token) return ls;
      }
    } catch(e) {}
    return null;
  }

  function saveSession(data){
    if (!data || !data.access_token) { clearSession(); return null; }
    var now = Math.floor(Date.now() / 1000);
    var exp = data.expires_at ? Number(data.expires_at) : (now + (Number(data.expires_in) || 3600));
    var prev = readSession();
    var user = data.user ? { id: data.user.id, email: data.user.email } : (prev && prev.user) || null;
    var s = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || (prev && prev.refresh_token) || null,
      expires_at: exp,
      user: user,
      ts: Date.now()
    };
    try { localStorage.setItem(SESS_KEY, JSON.stringify(s)); } catch(e) {}
    try { sessionStorage.removeItem(LEGACY_SESS_KEY); } catch(e) {}
    return s;
  }

  function clearSession(){
    subscriberCache = null;
    try { localStorage.removeItem(SESS_KEY); } catch(e) {}
    try { sessionStorage.removeItem(LEGACY_SESS_KEY); } catch(e) {}
  }

  var refreshPromise = null;
  function refreshSession(){
    if (refreshPromise) return refreshPromise;
    var s = readSession();
    if (!live || !s || !s.refresh_token) {
      clearSession();
      return Promise.resolve(null);
    }
    refreshPromise = fetch(base + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'apikey': cfg.supabaseAnonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    }).then(function(r){
      if (!r.ok) throw new Error('refresh failed');
      return r.json();
    }).then(function(d){
      refreshPromise = null;
      return saveSession(d);
    }).catch(function(){
      refreshPromise = null;
      clearSession();
      emitAuthChange();
      return null;
    });
    return refreshPromise;
  }

  function getValidSession(){
    var s = readSession();
    if (!s || !s.access_token) return Promise.resolve(null);
    var now = Math.floor(Date.now() / 1000);
    if (s.expires_at && s.expires_at <= now + 60) {
      if (s.refresh_token) return refreshSession();
      clearSession();
      return Promise.resolve(null);
    }
    return Promise.resolve(s);
  }

  function api(path, opts, retried){
    opts = opts || {};
    return getValidSession().then(function(s){
      if (!s || !s.access_token) {
        var e = new Error('Not signed in'); e.status = 401; throw e;
      }
      var headers = Object.assign({
        'apikey': cfg.supabaseAnonKey,
        'Authorization': 'Bearer ' + s.access_token,
        'Content-Type': 'application/json'
      }, opts.headers || {});
      return fetch(base + path, Object.assign({}, opts, { headers: headers })).then(function(r){
        if (r.status === 401 && !retried && s.refresh_token) {
          return refreshSession().then(function(ns){
            if (!ns) { var err = new Error('Session expired'); err.status = 401; throw err; }
            return api(path, opts, true);
          });
        }
        if (!r.ok) {
          return r.text().then(function(txt){
            var err = new Error('HTTP ' + r.status + (txt ? ': ' + txt.slice(0, 120) : ''));
            err.status = r.status;
            throw err;
          });
        }
        return r.status === 204 ? null : r.text().then(function(t){ return t ? JSON.parse(t) : null; });
      });
    });
  }

  var subscriberCache = null;
  function ensureSubscriber(reactivate){
    if (subscriberCache && !reactivate) return Promise.resolve(subscriberCache);
    return api('/rest/v1/rpc/ensure_my_subscriber', {
      method: 'POST',
      body: JSON.stringify({ p_consent_text: CONSENT_TEXT, p_reactivate: !!reactivate })
    }).then(function(rows){
      var row = Array.isArray(rows) ? rows[0] : rows;
      if (row && row.id) {
        subscriberCache = row;
        var s = readSession();
        if (s && (!s.user || !s.user.email)) {
          s.user = { id: s.user && s.user.id, email: row.email };
          try { localStorage.setItem(SESS_KEY, JSON.stringify(s)); } catch(e) {}
        }
      }
      return subscriberCache;
    });
  }

  function signOut(){
    var s = readSession();
    clearSession();
    if (live && s && s.access_token) {
      fetch(base + '/auth/v1/logout', {
        method: 'POST',
        headers: { 'apikey': cfg.supabaseAnonKey, 'Authorization': 'Bearer ' + s.access_token }
      }).catch(function(){});
    }
    renderHeader();
    emitAuthChange();
  }

  function emitAuthChange(){
    document.dispatchEvent(new CustomEvent('ss:authchange', { detail: { session: readSession(), subscriber: subscriberCache } }));
  }

  // ---------- Toast ----------
  var toastEl, toastMsgEl, toastTimer;
  function ensureToast(){
    if (toastEl) return;
    toastEl = document.createElement('div');
    toastEl.className = 'follow-toast';
    toastEl.hidden = true;
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    toastEl.setAttribute('aria-atomic', 'true');
    toastMsgEl = document.createElement('div');
    toastMsgEl.className = 'follow-toast-msg';
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'follow-toast-close';
    close.setAttribute('aria-label', 'Dismiss notification');
    close.textContent = '×';
    close.addEventListener('click', hideToast);
    toastEl.appendChild(toastMsgEl);
    toastEl.appendChild(close);
    document.body.appendChild(toastEl);
  }
  function hideToast(){
    clearTimeout(toastTimer);
    if (toastEl) { toastEl.hidden = true; toastMsgEl.innerHTML = ''; }
  }
  function showToast(html, durationMs){
    ensureToast();
    clearTimeout(toastTimer);
    toastMsgEl.innerHTML = html;
    toastEl.hidden = false;
    if (durationMs !== 0) toastTimer = setTimeout(hideToast, durationMs || 6500);
  }

  // ---------- Non-blocking area prompt (Precedence Rule) ----------
  // Never overwrites current page view state or saved alert settings silently.
  function maybePromptAreaSync(sub, prefs){
    if (!sub || !sub.id || typeof window.ssCurrentSearch !== 'function') return;
    var cur = window.ssCurrentSearch();
    if (!cur || !cur.zip) return;
    var savedZip = prefs && prefs.zip ? String(prefs.zip) : null;
    var savedRadius = prefs && prefs.radius_miles != null ? Number(prefs.radius_miles) : null;
    var curRadius = cur.radius != null && [10,25,50,100,250].indexOf(cur.radius) > -1 ? cur.radius : null;
    if (savedZip === cur.zip && savedRadius === curRadius) return;

    var existing = document.getElementById('ss-area-prompt');
    if (existing) existing.remove();

    var bar = document.createElement('div');
    bar.id = 'ss-area-prompt';
    bar.className = 'ss-area-prompt';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Alert area suggestion');

    var curDesc = cur.label + (curRadius != null ? (', ' + curRadius + ' mi') : ', anywhere');
    var keepLabel = savedZip
      ? ('Keep mine (' + savedZip + (savedRadius != null ? (', ' + savedRadius + ' mi') : '') + ')')
      : 'Not now';
    var updateLabel = savedZip ? 'Update' : 'Use for alerts';

    bar.innerHTML =
      '<span class="ss-area-prompt-text">Use <strong>' + esc(curDesc) + '</strong> for your alerts?</span>' +
      '<span class="ss-area-prompt-actions">' +
        '<button type="button" class="ss-area-btn ss-area-btn-primary" id="ss-area-yes">' + esc(updateLabel) + '</button>' +
        '<button type="button" class="ss-area-btn" id="ss-area-no">' + esc(keepLabel) + '</button>' +
      '</span>';
    document.body.appendChild(bar);

    document.getElementById('ss-area-no').addEventListener('click', function(){ bar.remove(); });
    document.getElementById('ss-area-yes').addEventListener('click', function(){
      var b = document.getElementById('ss-area-yes');
      b.disabled = true;
      api('/rest/v1/preferences?subscriber_id=eq.' + encodeURIComponent(sub.id), {
        method: 'PATCH',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify({ zip: cur.zip, radius_miles: curRadius })
      }).then(function(){
        bar.remove();
        showToast('<span>Alert area updated to ' + esc(curDesc) + ' ✓</span>', 4500);
      }).catch(function(){
        b.disabled = false;
        showToast('<span>Could not update alert area. You can change it on My alerts.</span>', 4500);
      });
    });
  }

  // ---------- Signed-in banner for new tab opened from email link ----------
  function showSignedInTabBanner(opts){
    var existing = document.getElementById('ss-tab-banner');
    if (existing) existing.remove();
    var bar = document.createElement('div');
    bar.id = 'ss-tab-banner';
    bar.className = 'ss-tab-banner';
    bar.setAttribute('role', 'status');
    var msg = opts && opts.handledElsewhere
      ? "You're signed in ✓ — your original tab has been updated. You can close this tab or keep browsing here."
      : "You're signed in ✓ — you can close this tab or keep browsing.";
    bar.innerHTML =
      '<div class="wrap ss-tab-banner-inner">' +
        '<span>' + esc(msg) + '</span>' +
        '<span class="ss-tab-banner-actions">' +
          '<a class="ss-area-btn" href="' + esc(getRoot() + 'alerts/') + '">My alerts</a>' +
          '<button type="button" class="ss-area-btn ss-area-btn-primary" id="ss-tab-dismiss">Keep browsing</button>' +
        '</span>' +
      '</div>';
    var header = document.querySelector('header');
    if (header && header.parentNode) header.parentNode.insertBefore(bar, header.nextSibling);
    else document.body.insertBefore(bar, document.body.firstChild);
    document.getElementById('ss-tab-dismiss').addEventListener('click', function(){ bar.remove(); });
  }

  // ---------- Pending actions & legacy migration ----------
  function readLegacyFollows(){
    try {
      var v = localStorage.getItem(LEGACY_FOLLOWS_KEY);
      var arr = v ? JSON.parse(v) : [];
      return Array.isArray(arr) ? arr.filter(function(x){ return typeof x === 'string' && x; }) : [];
    } catch(e) { return []; }
  }
  function clearLegacyFollows(){
    try { localStorage.removeItem(LEGACY_FOLLOWS_KEY); } catch(e) {}
  }
  function savePendingAction(act){
    try {
      if (act) {
        sessionStorage.setItem(PENDING_KEY, JSON.stringify(act));
        localStorage.setItem(WAITING_KEY, JSON.stringify({ ts: Date.now(), pending: act }));
      } else {
        sessionStorage.removeItem(PENDING_KEY);
        localStorage.removeItem(WAITING_KEY);
      }
    } catch(e) {}
  }
  function takePendingAction(){
    try {
      var raw = sessionStorage.getItem(PENDING_KEY);
      sessionStorage.removeItem(PENDING_KEY);
      localStorage.removeItem(WAITING_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch(e) { return null; }
  }
  function takeWaitingActionFromStorage(){
    try {
      var raw = localStorage.getItem(WAITING_KEY);
      localStorage.removeItem(WAITING_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.pending || (Date.now() - parsed.ts) > 30 * 60 * 1000) return null;
      return parsed.pending;
    } catch(e) { return null; }
  }

  function describePrefsShort(p){
    if (!p) return 'weekly digest + fee changes';
    var parts = [];
    if (p.alert_weekly_digest) parts.push('weekly digest');
    if (p.alert_premium_changes) parts.push('fee changes');
    if (p.alert_onetime_nearby) parts.push('one-time auctions');
    if (!parts.length && p.alert_new_houses) parts.push('new houses');
    return parts.length ? parts.join(' + ') : 'alerts paused';
  }

  // Note: restoreMap is ONLY true when a new tab is the sole tab (never changes an open tab's view!).
  function runPendingAction(act, restoreMap){
    if (!act) return Promise.resolve(null);
    if (restoreMap && act.mapView && typeof act.mapView.lat === 'number') {
      window.__ssPendingMapView = act.mapView;
      document.dispatchEvent(new CustomEvent('ss:restoremapview', { detail: act.mapView }));
    }
    if (act.type === 'follow' && Array.isArray(act.houseIds) && act.houseIds.length) {
      var ids = act.houseIds.concat(readLegacyFollows()).filter(function(x, i, a){ return x && a.indexOf(x) === i; });
      return ensureSubscriber(true).then(function(sub){
        if (!sub || !sub.id) return null;
        return Promise.all(ids.map(function(hid){
          return api('/rest/v1/followed_houses', {
            method: 'POST',
            body: JSON.stringify({ subscriber_id: sub.id, house_id: hid })
          }).catch(function(err){ if (err.status !== 409) throw err; });
        })).then(function(){
          clearLegacyFollows();
          return api('/rest/v1/preferences?select=zip,radius_miles,alert_weekly_digest,alert_premium_changes,alert_new_houses,alert_onetime_nearby,frequency&subscriber_id=eq.' + encodeURIComponent(sub.id)).catch(function(){ return []; });
        }).then(function(prefs){
          var p = Array.isArray(prefs) ? prefs[0] : null;
          var label = act.primaryName || (ids.length + ' auction house' + (ids.length === 1 ? '' : 's'));
          var extra = ids.length > 1 ? ' (+' + (ids.length - 1) + ' more)' : '';
          var prefTxt = describePrefsShort(p);
          var alertsHref = getRoot() + 'alerts/';
          showToast(
            '<span>Following ' + esc(label) + esc(extra) + ' ✓ — alerts: ' + esc(prefTxt) + '</span> ' +
            '<a href="' + esc(alertsHref) + '">Change</a>',
            8000
          );
          document.dispatchEvent(new CustomEvent('ss:followed', { detail: { ids: ids } }));
          maybePromptAreaSync(sub, p);
          return p;
        });
      }).catch(function(){
        showToast('<span>Signed in, but could not save that follow. Please click Follow again.</span>');
        return null;
      });
    }
    return Promise.resolve(null);
  }

  function checkAreaAfterPlainSignIn(){
    ensureSubscriber(false).then(function(sub){
      if (!sub || !sub.id) return;
      return api('/rest/v1/preferences?select=zip,radius_miles&subscriber_id=eq.' + encodeURIComponent(sub.id)).then(function(rows){
        maybePromptAreaSync(sub, Array.isArray(rows) ? rows[0] : null);
      });
    }).catch(function(){});
  }

  // ---------- Header account menu ----------
  function renderHeader(){
    renderCodeCopy();
    var nav = document.querySelector('header .nav-links');
    if (!nav) return;
    var slot = document.getElementById('ss-nav-auth');
    if (!slot) {
      slot = document.createElement('span');
      slot.id = 'ss-nav-auth';
      slot.className = 'nav-auth';
      nav.appendChild(slot);
    }
    var s = readSession();
    var root = getRoot();
    if (!s || !s.access_token) {
      slot.innerHTML = '<button type="button" class="nav-auth-btn" id="ss-signin-btn">Sign in</button>';
      document.getElementById('ss-signin-btn').addEventListener('click', function(){
        openModal({});
      });
      return;
    }
    var email = (subscriberCache && subscriberCache.email) || (s.user && s.user.email) || 'Account';
    slot.innerHTML =
      '<div class="nav-account">' +
        '<button type="button" class="nav-auth-btn nav-auth-user" id="ss-acct-btn" aria-expanded="false" aria-haspopup="menu">' +
          '<span class="nav-auth-email">' + esc(email) + '</span> <span aria-hidden="true">▾</span>' +
        '</button>' +
        '<div class="nav-menu" id="ss-acct-menu" role="menu" hidden>' +
          '<a role="menuitem" href="' + esc(root + 'alerts/') + '">My alerts</a>' +
          '<button type="button" role="menuitem" id="ss-signout-btn">Sign out</button>' +
        '</div>' +
      '</div>';
    var btn = document.getElementById('ss-acct-btn');
    var menu = document.getElementById('ss-acct-menu');
    btn.addEventListener('click', function(e){
      e.stopPropagation();
      var open = !menu.hidden;
      menu.hidden = open;
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
    });
    document.getElementById('ss-signout-btn').addEventListener('click', function(){
      menu.hidden = true;
      signOut();
      showToast('<span>Signed out.</span>', 3500);
    });
  }

  document.addEventListener('click', function(e){
    var menu = document.getElementById('ss-acct-menu');
    var btn = document.getElementById('ss-acct-btn');
    if (menu && !menu.hidden && !e.target.closest('.nav-account')) {
      menu.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  });

  // ---------- Sign-in Modal ----------
  var modalEl, lastFocus, activeOpts = {};

  function ensureModal(){
    if (modalEl) return modalEl;
    modalEl = document.createElement('div');
    modalEl.className = 'ss-modal-backdrop';
    modalEl.id = 'ss-auth-modal';
    modalEl.hidden = true;
    modalEl.innerHTML =
      '<div class="ss-modal" role="dialog" aria-modal="true" aria-labelledby="ss-modal-title">' +
        '<button type="button" class="ss-modal-close" aria-label="Close sign-in dialog">×</button>' +
        '<h2 id="ss-modal-title">Sign in or create a free account</h2>' +
        '<p id="ss-modal-sub" class="ss-modal-sub"></p>' +
        '<div id="ss-step-email">' +
          '<form id="ss-email-form" novalidate>' +
            '<label for="ss-email-input">Email address</label>' +
            '<input type="email" id="ss-email-input" name="email" required autocomplete="email" placeholder="you@example.com">' +
            '<input type="text" id="ss-hp-input" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px">' +
            '<button type="submit" class="btn ss-modal-btn" id="ss-send-btn">Email me a sign-in link</button>' +
            '<p class="ss-modal-consent">No password needed. By signing in, you agree to receive the ShippityShop auction alerts you choose. Unsubscribe in one click anytime.</p>' +
            '<p class="ss-modal-alt"><button type="button" class="ss-link-btn" id="ss-have-code-btn">Already have a ' + SIGNIN_CODE_LABEL + '?</button></p>' +
          '</form>' +
        '</div>' +
        '<div id="ss-step-code" hidden>' +
          '<p id="ss-code-intro" class="ss-modal-sub"></p>' +
          '<form id="ss-code-form" novalidate>' +
            '<label for="ss-code-email" id="ss-code-email-lbl" hidden>Email address</label>' +
            '<input type="email" id="ss-code-email" autocomplete="email" placeholder="you@example.com" hidden>' +
            '<label for="ss-code-input">' + SIGNIN_CODE_LABEL.charAt(0).toUpperCase() + SIGNIN_CODE_LABEL.slice(1) + ' from your email</label>' +
            '<input type="text" id="ss-code-input" inputmode="numeric" ' +
            'pattern="[0-9]{' + SIGNIN_CODE_LENGTH + '}" autocomplete="one-time-code" spellcheck="false" placeholder="' + '1234567890'.slice(0, SIGNIN_CODE_LENGTH) + '">' +
            '<button type="submit" class="btn ss-modal-btn" id="ss-verify-btn">Verify code &amp; sign in</button>' +
            '<p class="ss-modal-alt"><button type="button" class="ss-link-btn" id="ss-back-email-btn">Send a new link or use a different email</button></p>' +
          '</form>' +
        '</div>' +
        '<p id="ss-modal-msg" class="ss-modal-msg" role="status" aria-live="polite" hidden></p>' +
      '</div>';
    document.body.appendChild(modalEl);

    modalEl.addEventListener('click', function(e){
      if (e.target === modalEl) closeModal();
    });
    modalEl.querySelector('.ss-modal-close').addEventListener('click', closeModal);
    document.addEventListener('keydown', function(e){
      if (e.key === 'Escape' && modalEl && !modalEl.hidden) closeModal();
    });

    function setMsg(text, isErr){
      var m = document.getElementById('ss-modal-msg');
      m.hidden = !text;
      m.textContent = text || '';
      m.className = 'ss-modal-msg' + (isErr ? ' is-error' : '');
    }

    function showStep(step, emailVal){
      var s1 = document.getElementById('ss-step-email');
      var s2 = document.getElementById('ss-step-code');
      var ce = document.getElementById('ss-code-email');
      var cel = document.getElementById('ss-code-email-lbl');
      var ci = document.getElementById('ss-code-intro');
      if (step === 'code') {
        s1.hidden = true; s2.hidden = false;
        if (emailVal) {
          ce.value = emailVal; ce.hidden = true; cel.hidden = true;
          ci.textContent = 'We emailed a sign-in link and ' + SIGNIN_CODE_LABEL + ' to ' + emailVal + '. Click the link in your email (this tab will update automatically), or enter the ' + SIGNIN_CODE_LABEL + ' below:';
        } else {
          ce.hidden = false; cel.hidden = false;
          ci.textContent = 'Enter your email and the ' + SIGNIN_CODE_LABEL + ' from your sign-in email:';
        }
        setTimeout(function(){ (emailVal ? document.getElementById('ss-code-input') : ce).focus(); }, 20);
      } else {
        s2.hidden = true; s1.hidden = false;
        setTimeout(function(){ document.getElementById('ss-email-input').focus(); }, 20);
      }
    }

    document.getElementById('ss-have-code-btn').addEventListener('click', function(){
      setMsg('');
      var em = document.getElementById('ss-email-input').value.trim();
      showStep('code', em || '');
    });
    document.getElementById('ss-back-email-btn').addEventListener('click', function(){
      setMsg('');
      showStep('email');
    });

    document.getElementById('ss-email-form').addEventListener('submit', function(e){
      e.preventDefault();
      if (!live) { setMsg('Sign-in is not configured yet.', true); return; }
      var email = document.getElementById('ss-email-input').value.trim().toLowerCase();
      var hp = document.getElementById('ss-hp-input').value;
      if (!email || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)) {
        setMsg('Please enter a valid email address.', true);
        return;
      }
      var btn = document.getElementById('ss-send-btn');
      btn.disabled = true;
      setMsg('Sending sign-in link...');
      if (activeOpts.pendingAction) savePendingAction(activeOpts.pendingAction);
      else try { localStorage.setItem(WAITING_KEY, JSON.stringify({ ts: Date.now(), pending: null })); } catch(err) {}
      fetch(base + '/functions/v1/start-signin', {
        method: 'POST',
        headers: { 'apikey': cfg.supabaseAnonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, redirect_to: location.href, hp: hp })
      }).then(function(r){
        return r.json().catch(function(){ return {}; }).then(function(d){
          if (!r.ok) throw new Error(d.error || ('Could not send sign-in link (HTTP ' + r.status + ').'));
          return d;
        });
      }).then(function(){
        btn.disabled = false;
        setMsg('');
        showStep('code', email);
      }).catch(function(err){
        btn.disabled = false;
        setMsg(err.message || 'Could not send sign-in link. Please try again.', true);
      });
    });

    function verifyOtp(email, token, types){
      var t = types[0];
      return fetch(base + '/auth/v1/verify', {
        method: 'POST',
        headers: { 'apikey': cfg.supabaseAnonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, token: token, type: t })
      }).then(function(r){
        return r.json().catch(function(){ return {}; }).then(function(d){
          if (r.ok && d && d.access_token) return d;
          if (types.length > 1) return verifyOtp(email, token, types.slice(1));
          throw new Error((d && (d.msg || d.error_description || d.error)) || 'That code is invalid or expired.');
        });
      });
    }

    // Normalize before capping. A native maxlength would cut off pasted codes containing spaces.
    var codeInput = document.getElementById('ss-code-input');
    codeInput.addEventListener('input', function(e){
      var el = e.currentTarget;
      var clean = cleanCode(el.value);
      if (clean !== el.value) {
        var pos = el.selectionStart;
        var before = pos == null ? clean.length : cleanCode(el.value.slice(0, pos)).length;
        el.value = clean;
        try { el.setSelectionRange(before, before); } catch(err) {}
      }
    });
    codeInput.addEventListener('paste', function(e){
      var data = e.clipboardData || window.clipboardData;
      if (!data) return;
      e.preventDefault();
      var el = e.currentTarget;
      var digits = String(data.getData('text') || '').replace(/[^0-9]/g, '');
      var start = el.selectionStart == null ? el.value.length : el.selectionStart;
      var end = el.selectionEnd == null ? start : el.selectionEnd;
      // Pasting a complete code replaces any existing value.
      if (digits.length >= SIGNIN_CODE_LENGTH) { start = 0; end = el.value.length; }
      var before = cleanCode(el.value.slice(0, start) + digits);
      el.value = cleanCode(el.value.slice(0, start) + digits + el.value.slice(end));
      try { el.setSelectionRange(before.length, before.length); } catch(err) {}
    });

    // In-place code verification: zero page reload, preserves map view/filters/forms.
    document.getElementById('ss-code-form').addEventListener('submit', function(e){
      e.preventDefault();
      var email = (document.getElementById('ss-code-email').value || document.getElementById('ss-email-input').value || '').trim().toLowerCase();
      var code = cleanCode(document.getElementById('ss-code-input').value);
      if (!email) { setMsg('Please enter your email address.', true); return; }
      if (code.length !== SIGNIN_CODE_LENGTH) { setMsg('Please enter the ' + SIGNIN_CODE_LABEL + ' from your email.', true); return; }
      var btn = document.getElementById('ss-verify-btn');
      btn.disabled = true;
      setMsg('Verifying code...');
      verifyOtp(email, code, ['magiclink', 'email', 'signup']).then(function(d){
        saveSession(d);
        return ensureSubscriber(true);
      }).then(function(){
        btn.disabled = false;
        var pending = activeOpts.pendingAction || takePendingAction();
        savePendingAction(null);
        var cb = activeOpts.onSignedIn;
        closeModal();
        renderHeader();
        emitAuthChange();
        if (pending) {
          return runPendingAction(pending, false).then(function(){
            if (typeof cb === 'function') cb();
          });
        } else {
          showToast('<span>Signed in ✓</span>', 4000);
          checkAreaAfterPlainSignIn();
          if (typeof cb === 'function') cb();
        }
      }).catch(function(err){
        btn.disabled = false;
        setMsg(err.message || 'That code is invalid or expired. Please request a new one.', true);
      });
    });

    return modalEl;
  }

  function openModal(opts){
    opts = opts || {};
    activeOpts = opts;
    ensureModal();
    lastFocus = document.activeElement;
    document.getElementById('ss-modal-title').textContent = opts.title || 'Sign in or create a free account';
    document.getElementById('ss-modal-sub').textContent = opts.subtitle || 'Follow auction houses and sync your alert settings across all your devices. No password needed.';
    var emInput = document.getElementById('ss-email-input');
    if (opts.email) emInput.value = opts.email;
    document.getElementById('ss-code-input').value = '';
    document.getElementById('ss-step-email').hidden = false;
    document.getElementById('ss-step-code').hidden = true;
    var msgEl = document.getElementById('ss-modal-msg');
    if (opts.message) {
      msgEl.hidden = false;
      msgEl.textContent = opts.message;
      msgEl.className = 'ss-modal-msg' + (opts.isError ? ' is-error' : '');
    } else {
      msgEl.hidden = true;
      msgEl.textContent = '';
    }
    modalEl.hidden = false;
    setTimeout(function(){ emInput.focus(); }, 20);
  }

  function closeModal(){
    if (modalEl) modalEl.hidden = true;
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus(); } catch(e) {}
    }
  }

  // ---------- Verify incoming magic link (typically opened in a new tab) ----------
  function verifyTokenHash(tokenHash, types){
    var t = types[0];
    return fetch(base + '/auth/v1/verify', {
      method: 'POST',
      headers: { 'apikey': cfg.supabaseAnonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token_hash: tokenHash, type: t })
    }).then(function(r){
      return r.json().catch(function(){ return {}; }).then(function(d){
        if (r.ok && d && d.access_token) return d;
        if (types.length > 1) return verifyTokenHash(tokenHash, types.slice(1));
        throw new Error('Invalid or expired sign-in link.');
      });
    });
  }

  function handleIncomingAuth(){
    var qs = new URLSearchParams(location.search);
    var ssToken = qs.get('ss_token');
    var ssType = qs.get('ss_type') || 'magiclink';
    if (live && ssToken) {
      qs.delete('ss_token'); qs.delete('ss_type');
      var cleanQs = qs.toString();
      history.replaceState(null, '', location.pathname + (cleanQs ? '?' + cleanQs : '') + location.hash);
      var types = [ssType];
      if (types.indexOf('magiclink') < 0) types.push('magiclink');
      if (types.indexOf('email') < 0) types.push('email');
      if (types.indexOf('signup') < 0) types.push('signup');
      var startedAt = Date.now();
      return verifyTokenHash(ssToken, types).then(function(d){
        // Save session to localStorage -> fires 'storage' event in any waiting original tab!
        saveSession(d);
        return ensureSubscriber(true);
      }).then(function(){
        renderHeader();
        emitAuthChange();
        // Wait briefly to see if an open original tab claimed the sign-in and pending action.
        return new Promise(function(resolve){ setTimeout(resolve, 400); }).then(function(){
          var claimedAt = 0;
          try { claimedAt = Number(localStorage.getItem(CLAIMED_KEY) || '0'); } catch(e) {}
          if (claimedAt >= startedAt) {
            // Original tab handled the pending action; don't duplicate it!
            showSignedInTabBanner({ handledElsewhere: true });
            return;
          }
          // We are the only tab (e.g. opened on phone or original tab closed): run any pending action here.
          var pending = takePendingAction() || takeWaitingActionFromStorage();
          showSignedInTabBanner({ handledElsewhere: false });
          if (pending) return runPendingAction(pending, true);
        });
      }).catch(function(){
        openModal({
          message: 'That sign-in link has expired or was already used. Enter your email to get a fresh one.',
          isError: true
        });
      });
    }

    // Legacy implicit hash fallback (#access_token=...)
    if (location.hash.indexOf('access_token=') > -1) {
      var h = new URLSearchParams(location.hash.slice(1));
      saveSession({
        access_token: h.get('access_token'),
        refresh_token: h.get('refresh_token'),
        expires_in: Number(h.get('expires_in')) || 3600
      });
      history.replaceState(null, '', location.pathname + location.search);
      return ensureSubscriber(true).then(function(){
        renderHeader();
        emitAuthChange();
        var pending = takePendingAction();
        if (pending) return runPendingAction(pending, false);
      }).catch(function(){});
    }

    // Existing session check
    return getValidSession().then(function(s){
      if (!s) {
        renderHeader();
        if (qs.get('signin') === '1') {
          var preEmail = qs.get('email') || '';
          var expired = qs.get('status') === 'expired';
          qs.delete('signin'); qs.delete('email'); qs.delete('status');
          var rest = qs.toString();
          history.replaceState(null, '', location.pathname + (rest ? '?' + rest : ''));
          openModal({
            email: preEmail,
            title: 'Sign in to manage your alerts',
            subtitle: preEmail
              ? 'Click below to send a fresh sign-in link and ' + SIGNIN_CODE_LABEL + ' to ' + preEmail + '.'
              : 'Enter your email to get a sign-in link and ' + SIGNIN_CODE_LABEL + '.',
            message: expired ? 'That email link expired — request a fresh sign-in link below.' : ''
          });
        }
        return;
      }
      if (qs.get('signin') === '1') {
        qs.delete('signin'); qs.delete('email'); qs.delete('status');
        var r2 = qs.toString();
        history.replaceState(null, '', location.pathname + (r2 ? '?' + r2 : ''));
      }
      return ensureSubscriber(false).then(function(){
        renderHeader();
        emitAuthChange();
      }).catch(function(){
        renderHeader();
      });
    });
  }

  var readyPromise = handleIncomingAuth();

  // Cross-tab sync: when another tab completes magic-link sign-in, this original tab
  // claims it, closes its modal, updates the header, and runs its pending action in place
  // without reloading or touching map zoom/filters/form inputs!
  window.addEventListener('storage', function(e){
    if (e.key !== SESS_KEY) return;
    subscriberCache = null;
    var s = readSession();
    if (!s || !s.access_token) {
      renderHeader();
      emitAuthChange();
      return;
    }
    var modalOpen = !!(modalEl && !modalEl.hidden);
    var pending = activeOpts.pendingAction || takePendingAction();
    if (modalOpen || pending) {
      try { localStorage.setItem(CLAIMED_KEY, String(Date.now())); } catch(err) {}
      savePendingAction(null);
      var cb = activeOpts.onSignedIn;
      activeOpts = {};
      closeModal();
      ensureSubscriber(true).then(function(){
        renderHeader();
        emitAuthChange();
        if (pending) {
          return runPendingAction(pending, false).then(function(){
            if (typeof cb === 'function') cb();
          });
        } else {
          showToast('<span>Signed in ✓</span>', 4000);
          checkAreaAfterPlainSignIn();
          if (typeof cb === 'function') cb();
        }
      }).catch(function(){
        renderHeader();
        emitAuthChange();
      });
    } else {
      ensureSubscriber(false).then(function(){
        renderHeader();
        emitAuthChange();
      }).catch(function(){
        renderHeader();
        emitAuthChange();
      });
    }
  });

  window.ssAuth = {
    live: live,
    ready: readyPromise,
    getSession: readSession,
    getValidSession: getValidSession,
    getSubscriber: function(){ return subscriberCache; },
    ensureSubscriber: ensureSubscriber,
    api: api,
    openModal: openModal,
    closeModal: closeModal,
    signOut: signOut,
    showToast: showToast,
    hideToast: hideToast,
    readLegacyFollows: readLegacyFollows,
    clearLegacyFollows: clearLegacyFollows,
    describePrefsShort: describePrefsShort,
    esc: esc,
    getRoot: getRoot
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderHeader);
  } else {
    renderHeader();
  }
})();
