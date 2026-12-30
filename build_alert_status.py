import os
from build_common import *

HELP = '''<h2>When you'll hear from us</h2>
<p>The weekly PNW auction digest goes out <strong>Mondays at 7 AM Pacific Time</strong>. If you chose monthly alerts, those go out on the 1st of each month at 7:30 AM Pacific Time. If you chose change alerts as they happen, we check for new changes every day at 8 AM Pacific Time.</p>
<p><strong>No change, no email.</strong> We only send an email when there's something new that matches the auction houses and area you selected.</p>'''
ACTIONS = '''<p style="margin-top:22px;display:flex;gap:12px;flex-wrap:wrap;align-items:center">
<a class="btn" href="../">Manage my alerts</a>
<a class="btn" href="../../auction-houses/#map-wrap">View the auction house map</a>
</p>'''

JS = r"""<script>
(function(){
  var status = new URLSearchParams(location.search).get('status');
  if (!status) status = 'success';
  var sections = document.querySelectorAll('[data-status]');
  var found = false;
  sections.forEach(function(el){ if (el.getAttribute('data-status') === status) found = true; });
  if (!found) status = 'invalid';
  var h = document.querySelector('.page-hero h1');
  sections.forEach(function(el){
    var active = el.getAttribute('data-status') === status;
    el.hidden = !active;
    if (active) {
      h.textContent = el.getAttribute('data-title');
      var p = document.getElementById('status-intro');
      if (p) p.textContent = el.getAttribute('data-intro');
      document.title = el.getAttribute('data-title') + ' | ShippityShop';
    }
  });
  var next = document.getElementById('next-digest');
  if (next) {
    try {
      var fmt = new Intl.DateTimeFormat('en-US', {timeZone:'America/Los_Angeles', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', hourCycle:'h23', weekday:'short'});
      var parts = {};
      fmt.formatToParts(new Date()).forEach(function(p){ parts[p.type] = p.value; });
      var days = {Mon:0,Tue:1,Wed:2,Thu:3,Fri:4,Sat:5,Sun:6};
      var add = (7 - days[parts.weekday]) % 7;
      if (add === 0 && Number(parts.hour) >= 7) add = 7;
      var d = new Date(Date.UTC(Number(parts.year), Number(parts.month)-1, Number(parts.day)+add));
      next.textContent = 'Next weekly digest: ' + new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(d) + ' at 7 AM Pacific Time.';
      next.hidden = false;
    } catch(e) {}
  }
})();
</script>"""

def section(status, title, intro, content):
    hidden = "" if status == "success" else " hidden"
    return (f'<section data-status="{status}" data-title="{e(title)}" data-intro="{e(intro)}"{hidden}>'
            f'{content}</section>')

def build(slug, title, desc, intro, sections):
    path = f"alerts/{slug}/index.html"
    body = '<div class="wrap" style="padding-top:24px;padding-bottom:32px">' + "".join(sections) + ACTIONS + "</div>"
    head = '<meta name="robots" content="noindex, follow">\n<meta name="referrer" content="no-referrer">'
    page(path, title, desc, body, hero=(title.split(" | ")[0], intro), extra_js=JS, extra_head=head)
    p = os.path.join(ROOT, path)
    s = open(p).read()
    s = s.replace('<p class="crumbs"><a href="../../">Home</a> &rsaquo; </p>',
                  '<p class="crumbs"><a href="../../">Home</a> &rsaquo; <a href="../">Alerts</a></p>')
    s = s.replace("<p>" + intro + "</p>", '<p id="status-intro">' + intro + "</p>", 1)
    open(p, "w").write(s)

def build_status_pages():
    signup = '<p><a href="../../alerts/">Sign up for auction house alerts</a> to get a new confirmation email. If you already confirmed, use Manage my alerts below.</p>'
    confirmed_title = "Your PNW auction house alerts are confirmed"
    confirmed_intro = "We'll track the auction houses you follow and the area you selected."
    build("confirmed", "Auction House Alerts Confirmed | ShippityShop",
          "Your Pacific Northwest auction house alerts are confirmed. See what you'll receive and when your next auction digest goes out.",
          confirmed_intro, [
      section("success", confirmed_title, confirmed_intro,
        '''<h2 style="margin-top:0">What you'll get</h2>
<p>Depending on the alerts you chose, your emails can include:</p>
<ul>
<li>Changes to buyer's premiums or fees at auction houses in Washington, Oregon and Idaho</li>
<li>New auction houses added to the ShippityShop directory</li>
<li>Upcoming auctions at the houses you follow and in your selected area</li>
<li>New reseller tools and guides on ShippityShop</li>
</ul>
''' + HELP + '<p id="next-digest" class="notice" hidden></p>'),
      section("invalid", "This confirmation link isn't valid", "The link may have already been used, or it may be incomplete.",
        '<p>If you already confirmed your email, your auction house alerts are active and you don\'t need to do anything else.</p>' + signup),
      section("expired", "This confirmation link has expired", "Confirmation links expire after 7 days.",
        '<p>Your subscription was not changed by this expired link.</p>' + signup),
      section("retry", "We couldn't finish confirming your alerts", "Something went wrong on our end.",
        '<p>Please wait a moment and open the confirmation link in your email again.</p>'),
      section("retry-signin", "Your alerts are confirmed, but sign-in setup needs another try", "Your PNW auction house alerts are active.",
        '<p>We couldn\'t finish setting up Manage Alerts sign-in. Please open the same confirmation link from your email again in a moment.</p>'),
    ])

    build("unsubscribed", "Auction House Alerts Unsubscribed | ShippityShop",
          "Manage your Pacific Northwest auction house alerts, stop receiving alert emails, or sign up again.",
          "You won't receive any more PNW auction house alerts.", [
      section("success", "You're unsubscribed", "You won't receive any more PNW auction house alerts.",
        '''<h2 style="margin-top:0">Changed your mind?</h2>
<p>You can <a href="../../alerts/">sign up for auction house alerts</a> again anytime and choose the auction houses, area and updates you want.</p>
<p>Previously, these emails covered buyer's premium changes, new auction houses, upcoming auctions and new reseller tools. The weekly digest goes out Mondays at 7 AM Pacific Time, only when there's something new.</p>'''),
      section("invalid", "This unsubscribe link isn't valid", "We couldn't unsubscribe you because this link is invalid or incomplete.",
        '<p>Use the full unsubscribe link from your most recent alert email, or go to Manage my alerts below.</p>'),
      section("error", "We couldn't unsubscribe you", "Something went wrong on our end.",
        '<p>Please wait a moment and open the unsubscribe link in your email again, or go to Manage my alerts below.</p>'),
    ])

    build("followed", "Following Auction House | ShippityShop Alerts",
      "You are now following this Pacific Northwest auction house for alerts.",
      "One-tap follow from your ShippityShop alert email.", [
      section("success", "You're now following this auction house", "You'll get alerts when fees change or upcoming auctions are posted. No change, no email.",
        '<h2 style="margin-top:0">Now following: <span data-house-name>this auction house</span></h2>'
        '<p>Your followed houses and alert settings sync automatically across all your devices.</p>'
        '<p style="margin-top:16px"><a class="btn" href="../../auction-houses/">View on map</a> &nbsp; <a class="ss-area-btn" href="../">My alerts</a></p>'),
      section("unsubscribed", "Your alerts are currently paused", "We didn't add this house because you previously unsubscribed.",
        '<p>Sign in on <a href="../">My alerts</a> anytime to resume alerts and follow <span data-house-name>this auction house</span>.</p>'),
      section("invalid", "This follow link isn't valid", "We couldn't follow that auction house because the link is invalid or incomplete.",
        '<p>Open the <a href="../../auction-houses/">Map &amp; Directory</a> to follow any auction house directly.</p>'),
      section("error", "We couldn't save that follow right now", "Something went wrong on our end.",
        '<p>Please try tapping the link in your email again in a moment, or follow the house on the <a href="../../auction-houses/">Map &amp; Directory</a>.</p>'),
    ])

if __name__ == "__main__":
    build_status_pages()
    print("alert status pages built")
