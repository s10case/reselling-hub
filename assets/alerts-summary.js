// Shared live summary for alerts/ and alerts/manage/.
(function(){
  function describe(o, isManage){
    var loc = (o.location || '').trim();
    var place = /^\d{5}$/.test(loc) ? loc : (isManage ? 'your ZIP code' : 'the address you entered');
    var states = o.states || [];
    var chosen = states.length && states.length < 3 ? states : [];
    var n = o.followed || 0;
    var hasArea = !!(loc || chosen.length);
    var area = '';
    if (loc && o.radius !== 'anywhere') area = 'houses within ' + o.radius + ' mi of ' + place;
    else if (chosen.length || loc) area = 'houses';
    if (chosen.length) area += ' in ' + chosen.join(' and ');
    else if (loc && o.radius === 'anywhere') area = 'every house in WA, OR and ID';
    var followed = n + ' followed house' + (n === 1 ? '' : 's');
    var scope;
    if (n && hasArea) scope = followed + ' + ' + area;
    else if (n) scope = followed;
    else if (hasArea) scope = 'all ' + area;
    else scope = 'every house in the directory';
    var newScope = hasArea ? area : (n ? '' : 'every part of the directory');
    var when = {instant:'Instant emails', weekly:'A weekly email', monthly:'A monthly email'}[o.frequency] || 'A weekly email';
    var parts = [];
    if (o.premium) parts.push(when + ' when premiums or fees change for ' + scope + '.');
    var warning = '';
    if (o.newHouses) {
      if (n && !hasArea) {
        warning = 'You follow specific houses but haven\'t set an area, so you won\'t get alerts about new auction houses. Add a ZIP code and radius, or choose specific states, to get them.';
        parts.push('No new auction house alerts until you set an area.');
      } else if (hasArea && !(loc && o.radius === 'anywhere' && !chosen.length)) {
        parts.push(when + ' when we add a new auction house ' + newScope.replace(/^houses /, '') + '.');
      } else {
        parts.push(when + ' when we add a new auction house anywhere in the directory.');
      }
    }
    if (o.digest) parts.push('A weekly list of upcoming auctions from ' + scope + '.');
    if (o.onetime) {
      var otArea = (loc && o.radius !== 'anywhere') ? ('within ' + o.radius + ' mi of ' + place) : (chosen.length ? ('in ' + chosen.join(' and ')) : 'in WA, OR and ID');
      var otWhen = o.frequency === 'instant' ? 'At most one daily aggregated email for new one-time auctions ' : (when + ' with one-time auctions (plus a single closing-soon email for sales ending within 7 days) ');
      parts.push(otWhen + otArea + (o.onetimeRegular ? ', including regular sales from directory houses' : ', from sellers outside our directory') + '.');
    }
    if (o.content) parts.push(when + ' about new tools and guides.');
    if (!parts.length) return {text:'Choose at least one alert type. Until then, no emails.', warning:warning};
    if (parts.length === 1 && n && !hasArea && o.newHouses) return {text:parts[0] + ' No other emails.', warning:warning};
    return {text:parts.join(' ') + ' No other emails.', warning:warning};
  }
  function $(id){ return document.getElementById(id); }
  function bind(manage){
    var form = $(manage ? 'manage-editor' : 'alert-form');
    var out = $(manage ? 'm-summary-text' : 'summary-text');
    var warn = $(manage ? 'm-summary-warning' : 'summary-warning');
    if (!form || !out) return;
    function checked(id){ var el = $(id); return !!(el && el.checked); }
    function update(){
      var o;
      if (manage) {
        var hs = (form.dataset.houses || '').split(',').filter(Boolean);
        o = {location:$('m-zip').value, radius:$('m-radius').value,
             states:['WA','OR','ID'].filter(function(s){ return checked('m-st-' + s); }),
             followed:hs.length, premium:checked('m-premium_changes'), newHouses:checked('m-new_houses'),
             digest:checked('m-weekly_digest'), onetime:checked('m-onetime_nearby'), onetimeRegular:checked('m-onetime_include_regular'), content:checked('m-new_content'), frequency:$('m-frequency').value};
      } else {
        o = {location:$('location').value, radius:$('radius').value,
             states:['WA','OR','ID'].filter(function(s){ return checked('st-' + s); }),
             followed:Array.prototype.filter.call($('houses').selectedOptions, function(x){ return x.value; }).length,
             premium:checked('a-prem'), newHouses:checked('a-new'),
             digest:checked('a-dig'), onetime:checked('a-onetime'), onetimeRegular:checked('onetime_include_regular'), content:checked('a-content'), frequency:$('frequency').value};
      }
      var d = describe(o, manage);
      out.textContent = d.text;
      warn.hidden = !d.warning;
      warn.textContent = d.warning;
      var w2 = $(manage ? 'm-new-house-warning' : 'new-house-warning');
      if (w2) { w2.hidden = !d.warning; w2.textContent = d.warning; }
    }
    form.addEventListener('input', update);
    form.addEventListener('change', update);
    form.addEventListener('reset', function(){ setTimeout(update, 0); });
    form.addEventListener('alerts:update', update);
    update();
  }
  bind(false); bind(true);
  window.alertSummary = describe;
})();
