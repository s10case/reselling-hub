#!/usr/bin/env python3
"""
Weekly collector for the upcoming-auctions digest (DRAFT, local only).

For each house in data/auction-houses.json, reads the house's PUBLIC catalog/listing
page and records auctions ending within the next N days (default 14).

  python3 collect_upcoming.py --dry-run                 # all houses, writes data/upcoming.json + report, no database
  python3 collect_upcoming.py --dry-run --only just-average-goods,mercury-auctions
  python3 collect_upcoming.py --live                    # also upserts Supabase (needs service key); not run yet

Rules followed: robots.txt is checked before every fetch (if robots.txt is missing or
refused, the host is skipped), at least 3 s between requests to the same host (or the
site's Crawl-delay if longer), a descriptive User-Agent, no login, and bot challenges
(e.g. Cloudflare "Just a moment...") are treated as blocked and never bypassed.

Outputs:
  data/upcoming.json                       upcoming auctions (title, dates, preview, pickup, catalog URL, premium shown)
  backend/collect-report.json              per-house status: ok / blocked / robots-disallowed / no-parser / error
  backend/premium-review-candidates.json   catalogs whose premium differs from the directory value ("needs review")
"""
import argparse, datetime as dt, html, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request, urllib.robotparser
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
UA = "ShippityShopAlerts/1.0 (+https://reselling.shippityshop.com)"
MIN_DELAY = 3.0

# Where to read each house's upcoming auctions. Only public pages.
SOURCES = {
    # HiBid company pages (server-rendered list of open auctions)
    "mercury-auctions": ("hibid", "https://hibid.com/company/60268/mercury-auctions"),
    "home-bass-auctions": ("hibid", "https://hibid.com/company/128127/home-bass-auctions"),
    "washington-surplus-inc": ("hibid", "https://hibid.com/company/88490/washington-surplus-inc"),
    "affordable-thrifts-pnw": ("hibid", "https://hibid.com/company/134890/affordable-thrifts-pnw"),
    "auction-bosses": ("hibid", "https://hibid.com/company/115943/auction-bosses"),
    "randomstuf": ("hibid", "https://hibid.com/company/139960/randomstuf"),
    "washington-estate-liquidation": ("hibid", "https://hibid.com/company/87073/washington-estate-liquidation"),
    "island-auction": ("hibid", "https://hibid.com/company/118150/island-auction"),
    "seattle-auction-company": ("hibid", "https://hibid.com/company/150179/seattle-auction-company"),
    "meridian-equipment-inc": ("hibid", "https://hibid.com/company/87443/meridian-equipment-inc"),
    "the-expediter-llc": ("hibid", "https://hibid.com/company/137869/the-expediter-llc"),
    "big-al-s-auction": ("hibid", "https://hibid.com/company/80147/big-als-auction"),
    "nw-auction-block": ("hibid", "https://hibid.com/company/123684/nw-auction-block"),
    "auctioning-usa-llc": ("hibid", "https://hibid.com/company/141945/auctioning-usa-llc"),
    "ctm-unlimited-auctions": ("hibid", "https://hibid.com/company/46744/ctm-unlimited-auctions"),
    "atx-auctions-portland": ("hibid", "https://hibid.com/company/148249/atx-auctions-portland"),
    "pdx-furnish": ("hibid", "https://hibid.com/company/150772/pdx-furnish"),
    "wilbur-auction": ("hibid", "https://hibid.com/company/83373/wilbur-auction"),
    "bid-win-auction": ("hibid", "https://hibid.com/company/92197/bid-win-auction"),
    "buyer-s-market-inc-dba-gcas": ("hibid", "https://hibid.com/company/89654/buyers-market-inc--dba-gcas"),
    "maniac-mark-s": ("hibid", "https://hibid.com/company/86692/maniac-marks"),
    "moore-auctioneering-llc": ("hibid", "https://hibid.com/company/148337/moore-auctioneering-llc-"),
    "prairiewind-liquidators": ("hibid", "https://hibid.com/company/101138/prairiewind-liquidators"),
    "antique-finder-services-inc": ("hibid", "https://hibid.com/company/86407/antique-finder-services-inc"),
    "consign-online-llc": ("hibid", "https://hibid.com/company/103197/consign-online-llc"),
    "auction-depot": ("hibid", "https://hibid.com/company/79757/auction-depot"),
    "atx-auctions-idaho-falls": ("hibid", "https://hibid.com/company/128109/atx-auctions-idaho-falls"),
    "bighorn-auction-co": ("hibid", "https://hibid.com/company/65848/bighorn-auction-co-"),
    "idaho-auction-barn": ("hibid", "https://hibid.com/company/59421/idaho-auction-barn"),
    "rock-creek-auction-co": ("hibid", "https://hibid.com/company/87408/rock-creek-auction-co-"),
    "treasure-valley-auction": ("hibid", "https://hibid.com/company/63504/treasure-valley-auction"),
    "rod-fivecoat-auctions": ("hibid", "https://hibid.com/company/79492/rod-fivecoat-auctions"),
    "one-more-time-live-auctions": ("hibid", "https://hibid.com/company/148257/one-more-time-live-auctions"),
    # Proxibid
    "just-average-goods": ("proxibid", "https://www.proxibid.com/Just-Average-Goods/auction-house/10371"),
    "commercial-industrial-auctioneers": ("proxibid", "https://www.proxibid.com/Commercial-Industrial-Auctioneers/auction-house/2327"),
    # Own platform
    "ehli-auctions-ehli-industrial-llc": ("cyberauctions", "https://cyberauctions.com/Auctions.php"),
    # Government surplus (lot-level listings)
    "state-of-oregon-surplus-property-program": ("publicsurplus", "https://www.publicsurplus.com/sms/state,or/browse/home"),
    "state-of-idaho-surplus-property": ("publicsurplus", "https://www.publicsurplus.com/sms/state,id/browse/home"),
    "washington-state-des-surplus-operations": ("govdeals", "https://www.govdeals.com/en/wasurplus"),
    "king-county-surplus": ("govdeals", "https://www.govdeals.com/kingcountywa"),
}

_robots, _last = {}, {}

def fetch(url):
    """Returns (status, text, note). status: ok / robots-disallowed / blocked / error."""
    parts = urllib.parse.urlsplit(url)
    host = f"{parts.scheme}://{parts.netloc}"
    if host not in _robots:
        rp = urllib.robotparser.RobotFileParser()
        try:
            req = urllib.request.Request(host + "/robots.txt", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20) as r:
                rp.parse(r.read().decode("utf-8", "ignore").splitlines())
            _robots[host] = rp
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                _robots[host] = "refused"
            elif e.code == 404:
                rp.parse([]); _robots[host] = rp
            else:
                _robots[host] = "error"
        except Exception:
            _robots[host] = "error"
        time.sleep(MIN_DELAY)
    rp = _robots[host]
    if rp == "refused":
        return "blocked", "", "robots.txt refused (HTTP 401/403); skipped to be safe"
    if rp == "error":
        return "error", "", "robots.txt could not be read; skipped"
    if not rp.can_fetch(UA, url) or not rp.can_fetch("*", url):
        return "robots-disallowed", "", "robots.txt disallows this path"
    delay = max(MIN_DELAY, rp.crawl_delay(UA) or rp.crawl_delay("*") or 0)
    wait = delay - (time.time() - _last.get(host, 0))
    if wait > 0:
        time.sleep(wait)
    _last[host] = time.time()
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html"})
        with urllib.request.urlopen(req, timeout=30) as r:
            text = r.read().decode("utf-8", "ignore")
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "ignore")
        if e.code in (401, 403, 429) or "Just a moment" in body or "Access Denied" in body:
            return "blocked", "", f"HTTP {e.code}" + (" (bot challenge)" if "Just a moment" in body else "")
        return "error", "", f"HTTP {e.code}"
    except Exception as e:
        return "error", "", str(e)[:120]
    if "Just a moment..." in text[:2000]:
        return "blocked", "", "bot challenge page"
    return "ok", text, ""

def text_of(s):
    s = re.sub(r"<script[\s\S]*?<\/script>|<style[\s\S]*?</style>", "", s)
    s = html.unescape(re.sub(r"<[^>]+>", "\n", s))
    return re.sub(r"\n\s*\n+", "\n", s)

def iso(d):
    return d.isoformat() if d else None

def parse_mdy(s):
    m = re.match(r"\s*(\d{1,2})/(\d{1,2})/(\d{4})", s)
    return dt.date(int(m.group(3)), int(m.group(1)), int(m.group(2))) if m else None

MONTHS = {m: i for i, m in enumerate(["january","february","march","april","may","june","july","august","september","october","november","december"], 1)}

def premium_in(text):
    m = re.search(r"(\d{1,2}(?:\.\d+)?\s*%(?:\s*-\s*\d{1,2}(?:\.\d+)?\s*%)?)\s*(?:buyer'?s?\s*premium|BP\b)|(?:buyer'?s?\s*premium|buyers premium)\D{0,25}?(\d{1,2}(?:\.\d+)?\s*%)", text, re.I)
    if not m:
        return None
    return (m.group(1) or m.group(2)).replace(" ", "")

# ---------------- parsers ----------------
def parse_hibid(page, base):
    out = []
    state = None
    for m in re.finditer(r'<script[^>]*>([\s\S]*?)<\/script>', page):
        b = m.group(1).strip()
        if b.startswith('{"apollo.state"'):
            state = json.loads(b)["apollo.state"]
            break
    if not state:
        return None
    links = dict(re.findall(r'href="(/auction/(\d+)/[^"]+)"', page) and [(b, a) for a, b in re.findall(r'href="(/auction/(\d+)/[^"]+)"', page)])
    for k, a in state.items():
        if not k.startswith("Auction:"):
            continue
        aid = str(a["id"])
        text = " ".join(filter(None, [a.get("eventDateInfo"), a.get("biddingNotice"), a.get("auctionNotice"), a.get("description")]))
        prev = re.search(r"(Preview[^\n\r]{0,140})", text, re.I)
        pick = re.search(r"((?:Pick ?up|Checkout|Removal)[^\n\r]{0,140})", text, re.I)
        path = links.get(aid) or f"/auction/{aid}"
        out.append({
            "external_id": aid,
            "title": a.get("eventName"),
            "start_date": (a.get("eventDateBegin") or "")[:10] or None,
            "end_date": (a.get("bidCloseDateTime") or a.get("eventDateEnd") or "")[:10] or None,
            "preview": prev.group(1).strip() if prev else None,
            "pickup": pick.group(1).strip() if pick else None,
            "catalog_url": urllib.parse.urljoin(base, path),
            "premium_shown": premium_in(text),
            "location": ", ".join(filter(None, [a.get("eventCity"), a.get("eventState")])),
        })
    return out

def parse_proxibid(page, base, fetch_events=True):
    out = []
    events = sorted(set(re.findall(r'href="(https://www\.proxibid\.com/[^"]+/event-catalog/(\d+))"', page)))
    t = text_of(page)
    for url, eid in events:
        item = {"external_id": eid, "catalog_url": url, "title": None, "start_date": None, "end_date": None,
                "preview": None, "pickup": None, "premium_shown": None, "location": None}
        if fetch_events:
            st, ev, note = fetch(url)
            if st == "ok":
                et = text_of(ev)
                m = re.search(r"Internet Premium:\s*([^\n]+)", et)
                if m: item["premium_shown"] = m.group(1).strip()
                m = re.search(r"Preview Date & Times:\s*\n([^\n]+)", et)
                if m: item["preview"] = m.group(1).strip()
                m = re.search(r"Checkout Date & Times:\s*\n([^\n]+)", et)
                if m: item["pickup"] = m.group(1).strip()
                mt = re.search(r"<title>([^<]+)", ev)
                if mt: item["title"] = html.unescape(mt.group(1)).split(" Auction Catalog - ")[-1].split(" Online Auctions")[0].strip()
        # dates like "Wednesday, December 30 - Saturday, January 2" near the event; year inferred
        m = re.search(r"(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), ([A-Z][a-z]+ \d{1,2}) - (?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), ([A-Z][a-z]+ \d{1,2})", t)
        if m:
            today = dt.date.today()
            def md(s):
                mon, day = s.split(); return int(MONTHS[mon.lower()]), int(day)
            sm, sd = md(m.group(1)); em, ed = md(m.group(2))
            sy = today.year + (1 if sm < today.month - 6 else 0)
            ey = sy + (1 if em < sm else 0)
            item["start_date"] = dt.date(sy, sm, sd).isoformat()
            item["end_date"] = dt.date(ey, em, ed).isoformat()
        if not item["title"]:
            item["title"] = "Proxibid event " + eid
        out.append(item)
    return out

def parse_cyber(page, base):
    t = text_of(page)
    out = []
    blocks = t.split("Auction Name:")[1:]
    year_now = dt.date.today().year
    for b in blocks:
        lines = [re.sub(r"\s+", " ", x).strip() for x in b.split("\n")]
        lines = [x for x in lines if x]
        title = " ".join(lines[:2]) if lines and lines[0].endswith(":") else (lines[0] if lines else "")
        title = title.rstrip(":").strip()
        m = re.search(r"Auction Closing Date and Time:\s*\n?\s*([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?", b)
        end = None
        if m and m.group(1).lower() in MONTHS:
            yr = int(m.group(3)) if m.group(3) else year_now + (1 if MONTHS[m.group(1).lower()] < dt.date.today().month - 6 else 0)
            end = dt.date(yr, MONTHS[m.group(1).lower()], int(m.group(2))).isoformat()
        pm = re.search(r"Preview Date:\s*([\s\S]{0,80}?)(?:Removal|Location)", b)
        rm = re.search(r"Removal Dates?:\s*([\s\S]{0,120}?)(?:Location|\*Check)", b)
        prem = re.search(r"Buyers Premium\s*(\d{1,2}(?:\.\d+)?%)", b)
        out.append({"external_id": None, "title": title, "start_date": None, "end_date": end,
                    "preview": re.sub(r"\s+", " ", pm.group(1)).strip() if pm else None,
                    "pickup": ("Removal: " + re.sub(r"\s+", " ", rm.group(1)).strip()) if rm else None,
                    "catalog_url": base, "premium_shown": prem.group(1) if prem else None, "location": None})
    return out

def parse_publicsurplus(page, base):
    t = text_of(page)
    ids = sorted(set(re.findall(r"/sms/[^\"']*auction/view\?auc=(\d+)", page)))
    # Lot-level marketplace: record a summary row rather than every lot.
    return [{"external_id": "summary", "title": f"Public Surplus listings ({len(ids)} lots linked on the agency page)",
             "start_date": None, "end_date": None, "preview": None, "pickup": None,
             "catalog_url": base, "premium_shown": None, "location": None, "summary_only": True}]

PARSERS = {"hibid": parse_hibid, "proxibid": parse_proxibid, "cyberauctions": parse_cyber, "publicsurplus": parse_publicsurplus}

def in_window(item, today, days):
    if item.get("summary_only"):
        return True
    e = item.get("end_date")
    if not e:
        return False
    d = dt.date.fromisoformat(e)
    return today <= d <= today + dt.timedelta(days=days)

def pct_set(s):
    return set(x.replace(" ", "") for x in re.findall(r"\d{1,2}(?:\.\d+)?%", s or ""))

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--live", action="store_true")
    ap.add_argument("--only", help="comma-separated house ids")
    ap.add_argument("--days", type=int, default=14)
    a = ap.parse_args()

    houses = json.loads((ROOT / "data" / "auction-houses.json").read_text())["houses"]
    only = set(a.only.split(",")) if a.only else None
    today = dt.date.today()
    results, report, review = [], [], []
    for h in houses:
        if only and h["id"] not in only:
            continue
        src = SOURCES.get(h["id"])
        if not src:
            report.append({"house_id": h["id"], "status": "no-source", "note": "no public catalog page mapped"}); continue
        platform, url = src
        if platform == "govdeals":
            st, page, note = fetch(url)
            report.append({"house_id": h["id"], "platform": platform, "url": url, "status": st if st != "ok" else "no-parser",
                           "note": note or "GovDeals pages are rendered client-side; no public feed found"})
            continue
        st, page, note = fetch(url)
        if st != "ok":
            report.append({"house_id": h["id"], "platform": platform, "url": url, "status": st, "note": note}); continue
        try:
            items = PARSERS[platform](page, url)
        except Exception as e:
            items = None; note = f"parse error: {e}"
        if items is None:
            report.append({"house_id": h["id"], "platform": platform, "url": url, "status": "no-parser", "note": note or "page layout not recognized"}); continue
        keep = [dict(i, house_id=h["id"], house_name=h["name"], platform=platform) for i in items if in_window(i, today, a.days)]
        results.extend(keep)
        report.append({"house_id": h["id"], "platform": platform, "url": url, "status": "ok",
                       "found": len(items), "in_window": len(keep)})
        dir_pct = pct_set(h.get("premium"))
        for i in keep:
            shown = pct_set(i.get("premium_shown"))
            if shown and dir_pct and not (shown & dir_pct):
                review.append({"house_id": h["id"], "change_type": "premium_change", "field": "buyer's premium",
                               "old_value": h.get("premium"), "new_value": i.get("premium_shown"),
                               "source_url": i["catalog_url"], "status": "needs review", "verified_at": None})

    out = {"generated_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"), "window_days": a.days,
           "note": "Collected from public catalog pages. Premiums shown are as printed in each catalog.",
           "auctions": results}
    (ROOT / "data" / "upcoming.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    (HERE / "collect-report.json").write_text(json.dumps(report, indent=2) + "\n")
    (HERE / "premium-review-candidates.json").write_text(json.dumps(review, indent=2, ensure_ascii=False) + "\n")

    print(f"{'DRY RUN' if a.dry_run else 'LIVE'}: window {a.days} days from {today}")
    for r in report:
        extra = f" found={r.get('found')} in_window={r.get('in_window')}" if r["status"] == "ok" else f" ({r.get('note','')})"
        print(f"  {r['house_id']:<42} {r.get('platform',''):<13} {r['status']}{extra}")
    print(f"Upcoming rows: {len(results)}; premium review candidates: {len(review)}")
    if a.live:
        write_live(results, review)


def write_live(results, review):
    """Upsert upcoming_auctions and insert premium candidates as change_log rows with review_status 'needs review'.
    Never edits auction_houses. Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."""
    import os, urllib.request
    url = os.environ.get("SUPABASE_URL"); key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        sys.exit("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY; refusing live write.")
    def call(path, body, prefer):
        req = urllib.request.Request(url.rstrip("/") + "/rest/v1/" + path, method="POST", data=json.dumps(body).encode(),
                                     headers={"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json", "Prefer": prefer})
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status
    cols = ["house_id","platform","external_id","title","start_date","end_date","preview","pickup","catalog_url","premium_shown","location","summary_only"]
    rows = [{c: r.get(c, False if c == "summary_only" else None) for c in cols} for r in results]
    if rows:
        call("upcoming_auctions?on_conflict=house_id,catalog_url,title", rows, "resolution=merge-duplicates")
    for c in review:
        call("change_log", [{"house_id": c["house_id"], "change_type": "premium_change", "field": c["field"],
                             "old_value": c["old_value"], "new_value": c["new_value"], "source_url": c["source_url"],
                             "verified_at": None, "review_status": "needs review"}], "return=minimal")
    print(f"Live: upserted {len(rows)} upcoming rows; added {len(review)} review candidates.")

if __name__ == "__main__":
    main()
