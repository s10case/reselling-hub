#!/usr/bin/env python3
"""
Sync data/auction-houses.json into Supabase and record VERIFIED changes in change_log.

  python3 sync_houses.py --dry-run          # compare JSON with backend/houses-snapshot.json, print changes
  python3 sync_houses.py --live             # upsert auction_houses and insert change_log rows (needs service key)

Changes are written with verified_at = NULL. A person must review each change and set
verified_at (and source_url) before the sender will include it. Nothing is alerted automatically.
New houses get a 'new_house' change; premium changes get 'premium_change'.
"""
import argparse, json, os, sys, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "data" / "auction-houses.json"
SNAP = HERE / "houses-snapshot.json"

def load(p):
    return {h["id"]: h for h in json.loads(Path(p).read_text())["houses"]}

def diff(old, new):
    changes = []
    for hid, h in new.items():
        if hid not in old:
            changes.append({"house_id": hid, "change_type": "new_house", "field": None, "old_value": None,
                            "new_value": h["name"], "source_url": h.get("source")})
        elif old[hid].get("premium") != h.get("premium"):
            changes.append({"house_id": hid, "change_type": "premium_change", "field": "buyer's premium",
                            "old_value": old[hid].get("premium"), "new_value": h.get("premium"), "source_url": h.get("source")})
    return changes

def sb(path, method="GET", body=None, prefer=None):
    url = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/" + path
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    hd = {"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json"}
    if prefer: hd["Prefer"] = prefer
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None, headers=hd)
    with urllib.request.urlopen(req, timeout=30) as r:
        t = r.read().decode(); return json.loads(t) if t else None

def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--live", action="store_true")
    ap.add_argument("--init-snapshot", action="store_true", help="save current JSON as the baseline snapshot")
    a = ap.parse_args()
    new = load(DATA)
    if a.init_snapshot:
        SNAP.write_text(DATA.read_text()); print(f"Snapshot saved: {SNAP}"); return
    if a.dry_run:
        old = load(SNAP) if SNAP.exists() else new
        ch = diff(old, new)
        print(f"DRY RUN: {len(new)} houses; {len(ch)} change(s) vs snapshot" + ("" if SNAP.exists() else " (no snapshot yet, so none)"))
        for c in ch: print(" ", json.dumps(c, ensure_ascii=False))
        return
    rows = sb("auction_houses?select=id,name,premium")
    old = {r["id"]: r for r in rows}
    ch = diff(old, new)
    payload = [{"id": h["id"], "name": h["name"], "city": h["city"], "state": h["state"], "lat": h.get("lat"), "lng": h.get("lng"),
                "location_precision": h.get("location_precision"), "premium": h.get("premium"), "website": h.get("website")} for h in new.values()]
    sb("auction_houses", "POST", payload, "resolution=merge-duplicates")
    if ch:
        sb("change_log", "POST", [dict(c, verified_at=None) for c in ch])
    print(f"Upserted {len(payload)} houses; logged {len(ch)} unverified change(s) for review.")

if __name__ == "__main__":
    main()
