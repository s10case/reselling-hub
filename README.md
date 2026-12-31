# ShippityShop PNW Reselling Hub (draft, local only)

Planned address: https://reselling.shippityshop.com

Nothing here is deployed. No repo, DNS change, account sign-up or email has been made. Pages carry `noindex` while in draft; remove it before launch.

## What's in the draft

- `index.html` home
- `auction-houses/` directory of 40 WA/OR/ID auction houses and surplus programs, with filters and a Leaflet/OpenStreetMap map
- `alerts/` and `alerts/manage/` opt-in alerts (show "Alerts launching soon" until Supabase keys are added in `data/alerts-config.js`)
- `tools/` tools overview, plus the calculators moved over from tools.shippityshop.com:
  - `tools/auction-calculator/`
  - `tools/ebay-fee-calculator/`
  - `tools/more/` "More free tools" (not in the main nav): `tools/more/debt-payoff-calculator/`, `tools/more/pto-calculator/`
- `guides/`, `glossary/`, `sales-tax-guide/`, `shipping-guide/`, `pricing-research/`
- `sitemap.xml`, `robots.txt`
- `backend/` alerts scaffolding (Supabase schema, Edge Functions, sender, weekly collector)

## Rebuild and preview

```
cd /workspace/money-maker/reselling-hub
python3 build_part1.py && python3 build_part2.py && python3 build_part3.py && python3 build_alerts.py && python3 build_calculators.py
python3 validate.py
python3 -m http.server 8765
# open http://localhost:8765/
```

The calculators are copied from `/workspace/money-maker/deploy/tools-site/` by `build_calculators.py`. Their scripts, FAQ, JSON-LD and v2.0 Etsy CTA are unchanged; only the header, nav, footer and URLs change. The hub's sale banner and sale auto-hide (after Jan 16, 2027) apply on those pages too.

## Alerts backend

See `backend/schema.sql`, `backend/functions/`, `backend/sender.py`, `backend/sync_houses.py`.

Dry runs (send nothing):

```
cd backend
python3 collect_upcoming.py --dry-run
python3 sender.py --dry-run
```

### Who gets which alerts

A subscriber receives updates for every house they follow, plus every house in their area. The area is the selected states and the radius together. Leaving all three states checked means no state restriction.

- No area and no followed houses: every house in the directory.
- Followed houses and no area: only the followed houses. This subscriber gets no new-house alerts, and the form shows a warning.
- New auction houses are matched only against the subscriber's area.
- Each email item says why it matched, for example "you follow this house" or "within 25 mi of 98402 in WA".
- The upcoming-auctions digest is always weekly. Other alerts follow the chosen frequency. If nothing matches, no email is sent.

The dry run includes fake subscribers who follow houses and set a radius, only follow houses, only set a radius, or set nothing. Its output is saved in `backend/dry-run-output/`.

### Weekly upcoming-auctions collector

`backend/collect_upcoming.py` runs once a week, before the weekly digest, through a GitHub Action (for example Monday morning, with the weekly sender right after it). It reads each house's public catalog page, keeps auctions ending in the next 14 days, and writes:

- `data/upcoming.json`
- the `upcoming_auctions` table (live mode only, needs Supabase keys)
- `backend/collect-report.json` (per-house status)
- `backend/premium-review-candidates.json`

If a catalog shows a buyer's premium that differs from the directory, it adds a `change_log` candidate with `review_status = 'needs review'`. It never changes the directory by itself. It checks robots.txt before every fetch, waits at least 3 seconds between requests to the same host, uses no login, and treats bot challenges as blocked.

The weekly digest in `sender.py` reads upcoming auctions from `data/upcoming.json` (dry run) or the `upcoming_auctions` table (live).

Example workflow (not created anywhere yet):

```yaml
on:
  schedule:
    - cron: "0 15 * * 1"   # Mondays 15:00 UTC
jobs:
  weekly:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: python3 backend/collect_upcoming.py --live
        env: { SUPABASE_URL: "${{ secrets.SUPABASE_URL }}", SUPABASE_SERVICE_ROLE_KEY: "${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}" }
      - run: python3 backend/sender.py --live --kind weekly
        env:
          SUPABASE_URL: "${{ secrets.SUPABASE_URL }}"
          SUPABASE_SERVICE_ROLE_KEY: "${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}"
          RESEND_API_KEY: "${{ secrets.RESEND_API_KEY }}"
```

## Launch order (only after Mike approves)

1. Deploy the hub: create a GitHub Pages repo for `reselling.shippityshop.com`, add a `CNAME` file containing `reselling.shippityshop.com`, and add a Namecheap CNAME record `reselling` -> `shippityshop.github.io`. Leave MX and other records alone. Remove `noindex`.
2. Check that the hub and its four calculator pages load on the new subdomain.
3. Swap the tools repo to the redirect version in `/workspace/money-maker/deploy/tools-redirect/` (prepared, not pushed). Each old tools URL redirects to its new hub URL with a meta refresh, a JS redirect and `rel=canonical`. The `CNAME` file (`tools.shippityshop.com`) is kept.
4. Point the shippityshop.com apex redirect (`/workspace/money-maker/deploy/apex-redirect/`) to `https://reselling.shippityshop.com/` instead of `https://tools.shippityshop.com/`.
5. Update Search Console: submit the hub sitemap, and use the Change of Address or watch the redirects as old tools URLs drop out.
6. Alerts go live later, after Mike's free Supabase and Resend sign-ups and keys.

### Following houses from the directory

The directory map and list have Follow buttons. A signed-in subscriber follows or unfollows houses directly in Supabase under row-level security. Other visitors save their choices in the browser (localStorage key `shippityshop-pending-follows`) and can finish signing up on `alerts/`. That list is cleared after a successful signup.
