#!/usr/bin/env python3
"""
ShippityShop PNW reseller hub: alerts sender (DRAFT, local only).

Builds personalized alert emails from verified change_log entries and the
upcoming-auctions digest, matched to each subscriber's preferences.

  python3 sender.py --dry-run            # fake test subscribers, prints emails, sends nothing
  python3 sender.py --dry-run --kind weekly
  python3 sender.py --live               # real run; needs env vars (see README). Not run yet.

Env vars for --live: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, RESEND_API_KEY,
ALERTS_FROM (e.g. "ShippityShop Alerts <alerts@shippityshop.com>"),
SITE_URL (https://reselling.shippityshop.com), FUNCTIONS_URL (Supabase functions base),
MAILING_ADDRESS (physical postal address for CAN-SPAM).
"""
import argparse, datetime as dt, hashlib, hmac, html, json, math, os, sys, urllib.request, urllib.error
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SITE = os.environ.get("SITE_URL", "https://reselling.shippityshop.com")
FUNCTIONS = os.environ.get("FUNCTIONS_URL", "https://mfrusxzrwjjsiigxwxuq.supabase.co/functions/v1")
SENDER_NAME = "ShippityShop Alerts (Shippity Shop LLC)"
MAILING_ADDRESS = os.environ.get("MAILING_ADDRESS", "Shippity Shop LLC, 1712 6th Ave, Suite 100 PMB 1181, Tacoma, WA 98405")
CALC = SITE + "/tools/auction-calculator/"
STATE_NAMES = {"WA": "Washington", "OR": "Oregon", "ID": "Idaho"}

# ---------------------------------------------------------------- helpers
def haversine_miles(lat1, lng1, lat2, lng2):
    r = 3958.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))

def unsub_token(subscriber_id, secret):
    return hmac.new(secret.encode(), str(subscriber_id).encode(), hashlib.sha256).hexdigest()[:40]

def esc(s):
    return html.escape(str(s if s is not None else ""))

# ---------------------------------------------------------------- matching
ALL_STATES = {"WA", "OR", "ID"}

def area_info(sub):
    """Return (chosen states subset, radius or None, whether the subscriber set an area).
    All three states is the form default and means no state restriction."""
    prefs = sub["prefs"]
    states = set(prefs.get("states") or [])
    chosen = [] if not states or states == ALL_STATES else [x for x in ("WA", "OR", "ID") if x in states]
    has_loc = bool(prefs.get("zip")) or prefs.get("lat") is not None
    radius = prefs.get("radius_miles") if has_loc else None
    return chosen, radius, bool(chosen or has_loc)

def area_match(sub, house):
    """Why the house is in the subscriber's area, or None."""
    prefs = sub["prefs"]
    chosen, radius, has_area = area_info(sub)
    if not has_area:
        # Followers with no area get only their followed houses.
        return None if sub.get("followed") else "covers every house in the directory"
    if chosen and house.get("state") not in chosen:
        return None
    parts = []
    if radius:
        if prefs.get("lat") is None or house.get("lat") is None:
            return None
        if haversine_miles(prefs["lat"], prefs["lng"], house["lat"], house["lng"]) > radius:
            return None
        parts.append(f"within {radius} mi of {prefs.get('zip') or 'your location'}")
    if chosen:
        parts.append(("in " if parts else "") + ", ".join(chosen))
    if not parts:
        return "covers every house in the directory"
    return " ".join(parts) if radius else "in " + parts[0]

def match_reason(sub, house, new_house=False):
    area = area_match(sub, house)
    followed = house["id"] in set(sub.get("followed") or []) and not new_house
    if followed and area and area != "covers every house in the directory":
        return f"you follow this house; {area}"
    if followed:
        return "you follow this house"
    return area

def house_matches(sub, house):
    """In scope when the subscriber follows the house or the house is in their area."""
    return match_reason(sub, house) is not None

TYPE_PREF = {
    "premium_change": "alert_premium_changes",
    "new_house": "alert_new_houses",
    "upcoming_auction": "alert_weekly_digest",
    "new_content": "alert_new_content",
}

def select_changes(sub, changes, houses, kind, today):
    """Pick verified changes this subscriber wants, for this run kind."""
    prefs = sub["prefs"]
    freq = prefs.get("frequency", "weekly")
    out = []
    for c in changes:
        if not c.get("verified_at"):
            continue
        pref_key = TYPE_PREF.get(c["change_type"])
        if not pref_key or not prefs.get(pref_key):
            continue
        ctype = c["change_type"]
        if kind == "instant":
            # instant runs only serve instant subscribers, and only change alerts (not digests)
            if freq != "instant" or ctype in ("upcoming_auction",):
                continue
        elif kind in ("weekly", "monthly"):
            if ctype == "upcoming_auction":
                if kind != "weekly":
                    continue
            elif freq == "instant":
                continue  # already sent by instant runs
            elif freq != kind:
                continue
        if ctype == "new_content" or not c.get("house_id"):
            item = dict(c)
            item["match_reason"] = "you asked for new tools and guides" if ctype == "new_content" else "site-wide update"
            out.append(item)
            continue
        house = houses.get(c["house_id"])
        reason = match_reason(sub, house, new_house=(ctype == "new_house")) if house else None
        if reason:
            item = dict(c)
            item["match_reason"] = reason
            out.append(item)
    return out

# ---------------------------------------------------------------- templates
def _render_item(c, houses):
    house = houses.get(c.get("house_id") or "", {})
    name = house.get("name", "")
    where = f" ({house.get('city')}, {house.get('state')})" if house else ""
    src = c.get("source_url") or c.get("url") or house.get("website")
    src_html = f' <a href="{esc(src)}">Source</a>' if src else ""
    if c["change_type"] == "premium_change":
        date = str(c.get("verified_at") or "")[:10]
        date_h = f" Verified {esc(date)}." if date else ""
        return (f"<li><strong>{esc(name)}</strong>{esc(where)}: {esc(c.get('field') or 'buyer\'s premium')} changed "
                f"from <em>{esc(c.get('old_value'))}</em> to <em>{esc(c.get('new_value'))}</em>.{date_h}{src_html}</li>",
                f"- {name}{where}: {c.get('field') or 'buyer premium'} changed from {c.get('old_value')} to {c.get('new_value')}.{date_h} {src or ''}")
    if c["change_type"] == "new_house":
        return (f"<li>New in the directory: <strong>{esc(name)}</strong>{esc(where)}. Buyer's premium: {esc(house.get('premium'))}.{src_html}</li>",
                f"- New in the directory: {name}{where}. Buyer's premium: {house.get('premium')}. {src or ''}")
    if c["change_type"] == "upcoming_auction":
        dates = c.get("dates") or (c.get("event_date") or "")
        extra_h, extra_t = [], []
        if c.get("preview"):
            extra_h.append(f"Preview: {esc(c['preview'])}"); extra_t.append(f"Preview: {c['preview']}")
        if c.get("pickup"):
            extra_h.append(f"Pickup: {esc(c['pickup'])}"); extra_t.append(f"Pickup: {c['pickup']}")
        if c.get("premium_shown"):
            extra_h.append(f"Buyer's premium shown: {esc(c['premium_shown'])}"); extra_t.append(f"Buyer's premium shown: {c['premium_shown']}")
        cat = c.get("url") or src
        cat_h = f' <a href="{esc(cat)}">Catalog</a>' if cat else ""
        detail_h = ("<br><span style=\"font-size:13px;color:#5a6578\">" + " &middot; ".join(extra_h) + "</span>") if extra_h else ""
        detail_t = ("\n    " + "; ".join(extra_t)) if extra_t else ""
        return (f"<li><strong>{esc(c.get('title'))}</strong> at {esc(name)}{esc(where)}"
                f"{' (' + esc(dates) + ')' if dates else ''}.{cat_h}{detail_h}</li>",
                f"- {c.get('title')} at {name}{where}{' (' + dates + ')' if dates else ''}. {cat or ''}{detail_t}")
    return (f"<li><a href=\"{esc(c.get('url'))}\">{esc(c.get('title'))}</a></li>", f"- {c.get('title')}: {c.get('url')}")

def render_item(c, houses):
    h, t = _render_item(c, houses)
    reason = c.get("match_reason")
    if reason:
        note = f'<br><span style="font-size:13px;color:#002868">Why you\'re seeing this: {esc(reason)}</span>'
        h = h[:-len("</li>")] + note + "</li>"
        t += f"\n    Why you're seeing this: {reason}"
    return h, t

SECTION_TITLES = [("premium_change", "Buyer's premium and fee changes"), ("new_house", "New auction houses"),
                  ("upcoming_auction", "Upcoming auctions"), ("new_content", "New tools and guides")]

def build_email(sub, items, houses, secret, fake=False, kind=None):
    token = unsub_token(sub["id"], secret)
    unsub = f"{FUNCTIONS}/unsubscribe?sid={sub['id']}&t={token}"
    manage = f"{SITE}/alerts/manage/"
    sections_html, sections_txt = [], []
    for ctype, label in SECTION_TITLES:
        group = [c for c in items if c["change_type"] == ctype]
        if not group:
            continue
        rendered = [render_item(c, houses) for c in group]
        sections_html.append(f"<h2 style=\"font-size:17px;color:#002868\">{esc(label)}</h2><ul>" + "".join(r[0] for r in rendered) + "</ul>")
        sections_txt.append(label + "\n" + "\n".join(r[1] for r in rendered))
    prefs = sub["prefs"]
    scope = []
    if sub.get("followed"):
        scope.append("auction houses you follow")
    chosen, radius, has_area = area_info(sub)
    area = []
    if radius:
        area.append(f"within {radius} miles of {prefs.get('zip') or 'your location'}")
    if chosen:
        area.append(", ".join(STATE_NAMES.get(x, x) for x in chosen))
    if area:
        scope.append("in ".join(area) if len(area) == 1 else " ".join([area[0], "in", area[1]]))
    elif not sub.get("followed"):
        scope.append("every house in the directory")
    scope_txt = " + ".join(scope) or "your saved settings"
    n = len(items)
    mode = kind or prefs.get("frequency") or "weekly"
    specific = None
    if n == 1:
        item = items[0]
        name = houses.get(item.get("house_id"), {}).get("name")
        if item["change_type"] == "premium_change" and name:
            field = item.get("field")
            specific = (f"Auction fees changed at {name}" if field and "premium" not in field.lower()
                        else f"Buyer's premium changed at {name}")
        elif item["change_type"] == "new_house" and name:
            specific = f"New PNW auction house: {name}"
        elif item["change_type"] == "new_content":
            specific = f"New on ShippityShop Reselling Hub: {item.get('title') or 'new reseller tool or guide'}"
    fallback = {"weekly": "Your weekly PNW auction digest", "monthly": "Your monthly PNW auction digest",
                "instant": f"New updates for your PNW auction houses ({n})"}.get(mode, "Your weekly PNW auction digest")
    subject = " ".join((specific or fallback).splitlines()) + " – ShippityShop"
    fake_banner_html = '<p style="background:#fde4ea;padding:8px 12px;font-weight:bold">FAKE TEST EMAIL: generated from fake test subscribers in dry-run mode. Not sent.</p>' if fake else ""
    fake_banner_txt = "FAKE TEST EMAIL: generated from fake test subscribers in dry-run mode. Not sent.\n\n" if fake else ""
    body_html = f"""<!doctype html>
<html lang="en"><body style="font-family:Arial,Helvetica,sans-serif;color:#1b2433;line-height:1.5;max-width:620px;margin:0 auto;padding:16px">
{fake_banner_html}
<p style="font-weight:bold;color:#002868;font-size:20px;margin:0 0 8px">ShippityShop Alerts</p>
<p>Here are the updates that match your alert settings ({esc(scope_txt)}).</p>
{''.join(sections_html)}
<p><a href="{CALC}">Check a max bid with the free max-bid calculator</a> &middot; <a href="{SITE}/auction-houses/">Auction house directory</a></p>
<hr style="border:0;border-top:1px solid #dbe2ee;margin:20px 0">
<p style="font-size:12px;color:#5a6578">
You're getting this because you signed up for alerts at {SITE}/alerts/ and confirmed your email.<br>
<a href="{manage}">Manage my alerts</a> (change what you get or how often) &middot; <a href="{unsub}">Unsubscribe</a><br>
Sent by {esc(SENDER_NAME)}.<br>
{esc(MAILING_ADDRESS)}<br>
We never sell or share your email address.
</p>
</body></html>"""
    body_txt = (fake_banner_txt + "ShippityShop Alerts\n\n"
                f"Here are the updates that match your alert settings ({scope_txt}).\n\n"
                + "\n\n".join(sections_txt) +
                f"\n\nFree max-bid calculator: {CALC}\n\n--\n"
                f"You're getting this because you signed up for alerts at {SITE}/alerts/ and confirmed your email.\n"
                f"Manage my alerts: {manage}\nUnsubscribe: {unsub}\n"
                f"Sent by {SENDER_NAME}.\n{MAILING_ADDRESS}\nWe never sell or share your email address.\n")
    headers = {
        "List-Unsubscribe": f"<{unsub}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }
    return {"to": sub["email"], "subject": subject, "html": body_html, "text": body_txt, "headers": headers}

def upcoming_items(houses, today, days=14, rows=None):
    """Weekly digest items from the collector output (data/upcoming.json) or upcoming_auctions rows."""
    if rows is None:
        f = ROOT / "data" / "upcoming.json"
        rows = json.loads(f.read_text()).get("auctions", []) if f.exists() else []
    out = []
    for i, a in enumerate(rows):
        if a.get("house_id") not in houses:
            continue
        end = a.get("end_date")
        if not a.get("summary_only"):
            if not end:
                continue
            d = dt.date.fromisoformat(end)
            if not (today <= d <= today + dt.timedelta(days=days)):
                continue
        if a.get("start_date") and end:
            dates = a["start_date"] if a["start_date"] == end else f"{a['start_date']} to {end}"
        else:
            dates = f"closes {end}" if end else ""
        out.append({"id": f"upcoming:{a['house_id']}:{a.get('external_id') or a.get('title')}",
                    "house_id": a["house_id"], "change_type": "upcoming_auction", "title": a.get("title"),
                    "dates": dates, "event_date": end, "preview": a.get("preview"), "pickup": a.get("pickup"),
                    "premium_shown": a.get("premium_shown"), "url": a.get("catalog_url"),
                    "verified_at": a.get("collected_at") or "collected"})
    out.sort(key=lambda c: (c.get("event_date") or "9999", c["house_id"]))
    return out

# ---------------------------------------------------------------- data sources
def load_houses_json():
    data = json.loads((ROOT / "data" / "auction-houses.json").read_text())
    return {h["id"]: h for h in data["houses"]}

def fake_data(houses):
    """FAKE test subscribers and FAKE changes. example.com addresses are reserved and cannot receive mail."""
    ids = list(houses)
    tacoma = houses["just-average-goods"]
    all_alerts = {"alert_premium_changes": True, "alert_new_houses": True,
                  "alert_weekly_digest": True, "alert_new_content": False}
    tacoma_area = {"zip": "98402", "lat": 47.2529, "lng": -122.4443, "radius_miles": 25}
    subs = [
        {"id": "fake-0001", "email": "fake-follow-and-radius@example.com", "status": "confirmed",
         "prefs": {**all_alerts, **tacoma_area, "states": ["WA"], "frequency": "weekly"},
         "followed": ["idaho-auction-barn"]},
        {"id": "fake-0002", "email": "fake-follow-only@example.com", "status": "confirmed",
         "prefs": {**all_alerts, "states": ["WA", "OR", "ID"], "frequency": "weekly"},
         "followed": ["idaho-auction-barn"]},
        {"id": "fake-0003", "email": "fake-radius-only@example.com", "status": "confirmed",
         "prefs": {**all_alerts, **tacoma_area, "states": ["WA"], "frequency": "weekly"},
         "followed": []},
        {"id": "fake-0004", "email": "fake-unconfirmed@example.com", "status": "pending",
         "prefs": {"states": ["WA"], "frequency": "weekly", "alert_premium_changes": True}, "followed": []},
        {"id": "fake-0005", "email": "fake-nothing-set@example.com", "status": "confirmed",
         "prefs": {**all_alerts, "states": [], "frequency": "weekly"}, "followed": []},
        {"id": "fake-0006", "email": "fake-instant-follow-and-radius@example.com", "status": "confirmed",
         "prefs": {**all_alerts, **tacoma_area, "states": ["WA"], "alert_weekly_digest": False, "frequency": "instant"},
         "followed": ["idaho-auction-barn"]},
        {"id": "fake-0007", "email": "fake-idaho-monthly@example.com", "status": "confirmed",
         "prefs": {"states": ["ID"], "frequency": "monthly", "alert_premium_changes": True, "alert_new_houses": True,
                   "alert_weekly_digest": False, "alert_new_content": True},
         "followed": []},
        {"id": "fake-0008", "email": "fake-no-matching-changes@example.com", "status": "confirmed",
         "prefs": {"states": [], "frequency": "weekly", "alert_premium_changes": True, "alert_new_houses": True,
                   "alert_weekly_digest": False, "alert_new_content": False},
         "followed": ["wilbur-auction"]},
    ]
    changes = [
        {"id": 1, "house_id": "just-average-goods", "change_type": "premium_change", "field": "internet premium",
         "old_value": "18%", "new_value": "FAKE 17% (test value)", "verified_at": "2026-12-29T12:00:00Z",
         "source_url": tacoma["source"]},
        {"id": 2, "house_id": "idaho-auction-barn", "change_type": "premium_change", "field": "buyer's premium",
         "old_value": "13%", "new_value": "FAKE 12% (test value)", "verified_at": "2026-12-29T12:00:00Z",
         "source_url": houses["idaho-auction-barn"]["source"]},
        {"id": 3, "house_id": "home-bass-auctions", "change_type": "premium_change", "field": "buyer's premium",
         "old_value": "10%", "new_value": "FAKE unverified (test)", "verified_at": None,
         "source_url": houses["home-bass-auctions"]["source"]},
        {"id": 4, "house_id": "bighorn-auction-co", "change_type": "new_house", "verified_at": "2026-12-29T12:00:00Z",
         "source_url": houses["bighorn-auction-co"]["website"]},
        {"id": 5, "house_id": "ehli-auctions-ehli-industrial-llc", "change_type": "new_house", "verified_at": "2026-12-29T12:00:00Z",
         "source_url": houses["ehli-auctions-ehli-industrial-llc"]["website"]},
        {"id": 6, "house_id": None, "change_type": "new_content", "title": "FAKE new guide: auction terms (test)",
         "url": SITE + "/glossary/", "verified_at": "2026-12-29T12:00:00Z"},
    ]
    return subs, changes

# ---------------------------------------------------------------- live I/O (not used in dry-run)
def sb(path, method="GET", body=None):
    url = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/" + path
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json",
                                          "Prefer": "return=representation"})
    with urllib.request.urlopen(req, timeout=30) as r:
        txt = r.read().decode()
        return json.loads(txt) if txt else None

def load_live():
    houses = {h["id"]: h for h in sb("auction_houses?select=*")}
    subs_raw = sb("subscribers?select=id,email,status&status=eq.confirmed")
    prefs = {p["subscriber_id"]: p for p in sb("preferences?select=*")}
    follows = {}
    for f in sb("followed_houses?select=subscriber_id,house_id"):
        follows.setdefault(f["subscriber_id"], []).append(f["house_id"])
    subs = [{"id": s["id"], "email": s["email"], "status": s["status"], "prefs": prefs.get(s["id"], {}),
             "followed": follows.get(s["id"], [])} for s in subs_raw]
    changes = [c for c in sb("change_log?select=*&verified_at=not.is.null&order=verified_at.asc") if c.get("change_type") != "upcoming_auction"]
    changes += upcoming_items(houses, dt.date.today(), rows=sb("upcoming_auctions?select=*"))
    sent = sb("sends?select=subscriber_id,change_ids&status=eq.sent")
    already = {}
    for s in sent:
        already.setdefault(s["subscriber_id"], set()).update(s.get("change_ids") or [])
    return houses, subs, changes, already

def send_resend(email):
    payload = {"from": os.environ["ALERTS_FROM"], "to": [email["to"]], "subject": email["subject"],
               "html": email["html"], "text": email["text"], "headers": email["headers"]}
    req = urllib.request.Request("https://api.resend.com/emails", method="POST", data=json.dumps(payload).encode(),
                                 headers={"Authorization": "Bearer " + os.environ["RESEND_API_KEY"], "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode()).get("id")

# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true", help="use FAKE test subscribers, print emails, send nothing")
    mode.add_argument("--live", action="store_true", help="real run against Supabase + Resend")
    ap.add_argument("--kind", choices=["instant", "weekly", "monthly", "all"], default="all",
                    help="which run to simulate (default all)")
    ap.add_argument("--out", default=str(HERE / "dry-run-output"), help="folder for dry-run email files")
    args = ap.parse_args()
    kinds = ["instant", "weekly", "monthly"] if args.kind == "all" else [args.kind]
    today = dt.date.today()

    if args.dry_run:
        houses = load_houses_json()
        subs, changes = fake_data(houses)
        up = upcoming_items(houses, today)
        changes += up
        print(f"Weekly digest source: {len(up)} upcoming auction(s) from data/upcoming.json (collected from public catalog pages).")
        already = {}
        secret = "dry-run-fake-secret"
        out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
        print("=== DRY RUN with FAKE test subscribers. Nothing is sent. ===")
    else:
        for k in ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY", "ALERTS_FROM", "MAILING_ADDRESS", "UNSUBSCRIBE_SECRET"]:
            if not os.environ.get(k):
                sys.exit(f"Missing env var {k}; refusing to run live.")
        houses, subs, changes, already = load_live()
        secret = os.environ["UNSUBSCRIBE_SECRET"]

    total = 0
    for kind in kinds:
        for sub in subs:
            if sub.get("status") != "confirmed":
                if args.dry_run:
                    print(f"[{kind}] skip {sub['email']} (FAKE, status={sub.get('status')}: not confirmed)")
                continue
            items = [c for c in select_changes(sub, changes, houses, kind, today)
                     if c["id"] not in already.get(sub["id"], set())]
            if not items:
                if args.dry_run:
                    print(f"[{kind}] no email for {sub['email']} (nothing new)")
                continue
            email = build_email(sub, items, houses, secret, fake=args.dry_run, kind=kind)
            total += 1
            if args.dry_run:
                stem = out / f"{kind}-{sub['id']}"
                stem.with_suffix(".html").write_text(email["html"])
                stem.with_suffix(".txt").write_text(email["text"])
                print(f"\n[{kind}] FAKE subscriber {sub['email']} -> {len(items)} item(s)")
                print(f"  Subject: {email['subject']}")
                print(f"  Headers: {json.dumps(email['headers'])}")
                print("  " + email["text"].replace("\n", "\n  "))
                print(f"  Saved: {stem.with_suffix('.html')}")
            else:
                key = f"{kind}:{today.isoformat()}"
                try:
                    mid = send_resend(email)
                    sb("sends", "POST", {"subscriber_id": sub["id"], "kind": "digest" if kind != "instant" else "alert",
                                         "dedupe_key": key, "change_ids": [c["id"] for c in items],
                                         "provider_message_id": mid, "status": "sent",
                                         "sent_at": dt.datetime.now(dt.timezone.utc).isoformat()})
                except urllib.error.HTTPError as ex:
                    sb("sends", "POST", {"subscriber_id": sub["id"], "kind": "alert", "dedupe_key": key,
                                         "status": "failed", "error": f"HTTP {ex.code}"})
    print(f"\n{'DRY RUN: ' if args.dry_run else ''}{total} email(s) built.")

if __name__ == "__main__":
    main()
